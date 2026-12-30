"""Prepare published sales deductions and physical return updates."""

# ruff: noqa: RUF001 -- Chinese user-facing punctuation.
import hashlib
import json
from collections import defaultdict
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.engine import Connection

from app.catalog.normalization import seller_sku_match_v1
from app.production.fba_return_reviews import fingerprint, has_receipt


def report_projection(
    reports: list[dict[str, Any]],
    scope: dict[str, Any],
    identities: list[dict[str, Any]],
    actions: list[dict[str, Any]],
    *,
    snapshot_cutoffs: dict[str, str] | None = None,
    as_of: date | None = None,
    return_reviews: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Published sales deduct stock; accepted physical returns restore stock."""
    by_code = {
        seller_sku_match_v1(item["seller_sku"]).utf8: item
        for item in identities
        if str(item["scope_id"]) == str(scope["id"])
    }
    sales: dict[tuple[str, str], int] = defaultdict(int)
    sales_versions: dict[tuple[str, str], set[str]] = defaultdict(set)
    sales_sources: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    returns: dict[str, dict[str, Any]] = {}
    conflicting_returns: set[str] = set()
    issues = []
    sales_complete = True
    covered_issues = []
    reviewed_returns = []
    reviews = {
        (str(item["version_id"]), str(item["source_row"])): item
        for item in return_reviews or []
    }
    report_ids = set()
    report_types: dict[str, set[str]] = defaultdict(set)
    report_dates = set()
    cutoffs = snapshot_cutoffs or {}

    def covered(sku: str, quality: str, day: str) -> bool:
        cutoff = cutoffs.get(f"{sku}:{quality}")
        return cutoff is not None and day <= cutoff

    def add_return_issue(
        row: dict[str, Any], sku: str, identity: dict[str, Any], issue: dict[str, Any]
    ) -> None:
        # A later verified balance settles current stock, not missing source
        # fields. Preserve the source gap without asking to book it again.
        cutoff = cutoffs.get(f"{sku}:QUALIFIED")
        stamp = row["return_date"]
        if isinstance(stamp, str):
            stamp = datetime.fromisoformat(stamp)
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=UTC)
        day = stamp.astimezone(ZoneInfo("America/Los_Angeles")).date().isoformat()
        if (
            cutoff
            and day <= cutoff
            and str(row["report_date"]) <= cutoff
            and (as_of is None or cutoff <= as_of.isoformat())
            and str(row["detailed_disposition"]).strip().upper() == "SELLABLE"
            and int(row["quantity"]) > 0
            and row["asin"] == identity["asin"]
            and (not row["fnsku"] or row["fnsku"] == identity["fnsku"])
        ):
            covered_issues.append(
                {
                    **issue,
                    "original_code": issue["code"],
                    "original_message": issue["message"],
                    "message": "已赔付，未补入库"
                    if str(row["status"]).strip().casefold() == "reimbursed"
                    else "缺少LPN，原始资料保留",
                    "code": "snapshot_covered_source",
                    "snapshot_on": cutoff,
                }
            )
        else:
            issues.append(issue)

    for row in reports:
        if as_of is not None and str(row["report_date"]) > as_of.isoformat():
            continue
        report_ids.add(str(row["version_id"]))
        report_types[row["report_type"]].add(str(row["version_id"]))
        report_dates.add(str(row["report_date"]))
        code = str(row["sku"])
        identity = by_code.get(seller_sku_match_v1(code).utf8)
        location = f"{row['report_date']} 第{row['source_row']}行"
        issue_context = {
            "seller_sku": code,
            "sku_id": str(identity["sku_id"]) if identity else None,
            "report_date": str(row["report_date"]),
            "source_row": row["source_row"],
            "report_version_id": str(row["version_id"]),
        }
        if identity is None:
            if row["report_type"] == "business_report":
                sales_complete = False
            issues.append(
                issue_context
                | {
                    "code": "unmatched_product",
                    "message": "尚未匹配FBA商品",
                    "label": f"{location} {code} 尚未匹配FBA商品",
                }
            )
            continue
        if str(identity["tracked"]).lower() not in {"true", "1"}:
            if row["report_type"] == "business_report":
                sales_complete = False
            issues.append(
                issue_context
                | {
                    "code": "not_tracked",
                    "message": "尚未纳入跟踪",
                    "label": f"{location} {code} 尚未纳入跟踪",
                }
            )
            continue
        sku = str(identity["sku_id"])
        if row["report_type"] == "business_report":
            amount = int(row["units_ordered"])
            if amount < 0:
                sales_complete = False
                issues.append(
                    issue_context
                    | {
                        "code": "negative_sales",
                        "message": "下单数量不能为负数",
                        "label": f"{location} 下单数量不能为负数",
                    }
                )
                continue
            sales[str(row["report_date"]), sku] += amount
            sales_versions[str(row["report_date"]), sku].add(str(row["version_id"]))
            sales_sources[str(row["report_date"]), sku].append(
                {
                    "report_date": str(row["report_date"]),
                    "version_id": str(row["version_id"]),
                    "source_row": row["source_row"],
                }
            )
            continue

        if str(row["status"]).strip().casefold() != "unit returned to inventory":
            review = reviews.get((str(row["version_id"]), str(row["source_row"])))
            source_fingerprint = fingerprint(row, str(scope["id"]), sku)
            eligible = (
                str(row["status"]).strip().casefold()
                in {"reimbursed", "immediate_liquidation"}
                and int(row["quantity"]) > 0
                and row["asin"] == identity["asin"]
                and (not row["fnsku"] or row["fnsku"] == identity["fnsku"])
                and not has_receipt(actions, str(scope["id"]), sku, row["order_id"])
            )
            review_context = {
                **issue_context,
                "source_fingerprint": source_fingerprint,
                "review_revision": str(review["revision"]) if review else "0",
                "review_eligible": eligible,
                "original_status": row["status"],
                "original_disposition": row["detailed_disposition"],
                "quantity": str(row["quantity"]),
            }
            if (
                eligible
                and review
                and review["source_fingerprint"] == source_fingerprint
                and review["decision"] == "NOT_RECEIVED"
            ):
                reviewed_returns.append(
                    {
                        **review_context,
                        **{
                            key: str(review[key])
                            for key in ("decision", "reason", "actor_id", "created_at")
                        },
                    }
                )
                continue
            if str(row["status"]).strip().casefold() not in {
                "reimbursed",
                "immediate_liquidation",
            }:
                review_context = issue_context
            add_return_issue(
                row,
                sku,
                identity,
                review_context
                | {
                    "code": "return_status",
                    "message": "实物退回状态待核",
                    "label": f"{location} {code} 实物退回状态待核",
                },
            )
            continue
        has_manual_return = any(
            str(action["scope_id"]) == str(scope["id"])
            and action["kind"] == "RETURN"
            and action["status"] == "POSTED"
            and not action["payload"].get("report_return_key")
            and any(
                str(line["sku_id"]) == sku
                and line.get("customer_order_ref") == row["order_id"]
                for line in action["payload"]["lines"]
            )
            for action in actions
        )
        if has_manual_return:
            issues.append(
                issue_context
                | {
                    "code": "manual_return",
                    "message": "已有人工退回，需核对关联",
                    "label": f"{location} {code} 已有人工退回，请核对关联",
                }
            )
            continue
        if not row["license_plate_number"] or int(row["quantity"]) < 1:
            add_return_issue(
                row,
                sku,
                identity,
                issue_context
                | {
                    "code": "return_identity",
                    "message": "缺少有效退回数量或LPN",
                    "label": f"{location} {code} 缺少有效退回数量或LPN",
                },
            )
            continue
        if row["asin"] != identity["asin"] or (
            row["fnsku"] and row["fnsku"] != identity["fnsku"]
        ):
            issues.append(
                issue_context
                | {
                    "code": "platform_identity",
                    "message": "ASIN或FNSKU不一致",
                    "label": f"{location} {code} ASIN或FNSKU不一致",
                }
            )
            continue
        stamp = row["return_date"]
        if isinstance(stamp, str):
            stamp = datetime.fromisoformat(stamp)
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=UTC)
        local = stamp.astimezone(ZoneInfo("America/Los_Angeles"))
        if as_of is not None and local.date() > as_of:
            continue
        if local.date().isoformat() <= str(scope["cutoff_on"]):
            continue
        event = hashlib.sha256(
            json.dumps(
                [
                    row["order_id"],
                    sku,
                    row["license_plate_number"],
                    stamp.astimezone(UTC).isoformat(),
                ],
                ensure_ascii=False,
            ).encode()
        ).hexdigest()
        if event in conflicting_returns:
            continue
        disposition = str(row["detailed_disposition"]).strip().upper()
        damaged = {
            "CUSTOMER_DAMAGED",
            "DEFECTIVE",
            "CARRIER_DAMAGED",
            "WAREHOUSE_DAMAGED",
            "DISTRIBUTOR_DAMAGED",
            "EXPIRED",
            "UNSELLABLE",
        }
        if disposition and disposition != "SELLABLE" and disposition not in damaged:
            issues.append(
                issue_context
                | {
                    "code": "return_disposition",
                    "message": "实物退回处置待核",
                    "label": f"{location} {code} 处置结果待核 {disposition}",
                }
            )
            continue
        primary_reasons = {
            "WAREHOUSE_DAMAGED",
            "CARRIER_DAMAGED",
            "DEFECTIVE",
            "CUSTOMER_DAMAGED",
        }
        reason_code = "UNCLASSIFIED"
        if disposition in damaged:
            reason_code = disposition if disposition in primary_reasons else "OTHER"
        item = {
            "sku_id": sku,
            "units": str(row["quantity"]),
            "quality": "DEFECTIVE" if disposition in damaged else "QUALIFIED",
            "reason_code": reason_code,
            "raw_disposition": disposition,
            "customer_order_ref": row["order_id"],
            "source_event_ref": "report-return:" + event,
            "occurred_at": local.isoformat(),
            "report_version_id": str(row["version_id"]),
        }
        prior = returns.get(event)
        if prior and any(
            prior[k] != item[k]
            for k in ("units", "quality", "reason_code", "raw_disposition")
        ):
            issues.append(
                issue_context
                | {
                    "code": "return_conflict",
                    "message": "同一退回存在不同数量或状态",
                    "label": f"{location} {code} 同一退回存在不同数量或状态",
                }
            )
            returns.pop(event)
            conflicting_returns.add(event)
            continue
        returns[event] = item
    sales_updates = []
    for (day, sku), amount in sorted(sales.items()):
        stamp = datetime.fromisoformat(day + "T23:59:59").replace(
            tzinfo=ZoneInfo("America/Los_Angeles")
        )
        sales_updates.append(
            {
                "sku_id": sku,
                "report_units": str(amount),
                "business_date": day,
                "occurred_at": stamp.isoformat(),
                "report_version_ids": sorted(sales_versions[day, sku]),
            }
        )
    manual: dict[tuple[str, str], int] = defaultdict(int)
    automatic: dict[tuple[str, str], int] = defaultdict(int)
    for action in actions:
        if (
            str(action["scope_id"]) != str(scope["id"])
            or action["status"] != "POSTED"
            or action["kind"] != "FULFILLMENT"
        ):
            continue
        day = (
            datetime.fromisoformat(action["occurred_at"])
            .astimezone(ZoneInfo("America/Los_Angeles"))
            .date()
            .isoformat()
        )
        target = automatic if action["payload"].get("report_sales_key") else manual
        for line in action["payload"]["lines"]:
            target[day, str(line["sku_id"])] += int(line["units"])
    sync_issues = []
    labels = {str(item["sku_id"]): item["seller_sku"] for item in by_code.values()}
    for key in sorted(sales.keys() | automatic.keys()):
        if covered(key[1], "QUALIFIED", key[0]) or (
            as_of is not None and key[0] > as_of.isoformat()
        ):
            continue
        if key not in sales and issues:
            continue
        expected = max(0, sales.get(key, 0) - manual[key])
        if automatic[key] != expected:
            sync_issues.append(
                {
                    "code": "sales_pending",
                    "message": "销售库存待更新",
                    "sku_id": key[1],
                    "seller_sku": labels.get(key[1], key[1]),
                    "report_date": key[0],
                    "label": (
                        f"{key[0]} {labels.get(key[1], key[1])}销售库存尚未更新，"
                        "请核对可售数量后重试库存更新"
                    ),
                }
            )
    posted_returns = {
        action["payload"]["report_return_key"]: action["payload"]["lines"][0]
        for action in actions
        if str(action["scope_id"]) == str(scope["id"])
        and action["kind"] == "RETURN"
        and action["status"] == "POSTED"
        and action["payload"].get("report_return_key")
    }
    expected_returns = {item["source_event_ref"]: item for item in returns.values()}
    for key in posted_returns.keys() | expected_returns.keys():
        if key not in expected_returns and issues:
            continue
        expected_return, posted = expected_returns.get(key), posted_returns.get(key)
        if (
            expected_return is None
            or posted is None
            or any(
                str(expected_return[field]) != str(posted[field])
                for field in ("units", "quality")
            )
        ):
            item = (
                expected_return if expected_return is not None else posted_returns[key]
            )
            day = (
                datetime.fromisoformat(item["occurred_at"])
                .astimezone(ZoneInfo("America/Los_Angeles"))
                .date()
                .isoformat()
            )
            if covered(str(item["sku_id"]), str(item["quality"]), day) or (
                as_of is not None and day > as_of.isoformat()
            ):
                continue
            sync_issues.append(
                {
                    "code": "return_pending",
                    "message": "退货库存待更新",
                    "sku_id": str(item["sku_id"]),
                    "report_date": day,
                    "seller_sku": labels.get(str(item["sku_id"]), str(item["sku_id"])),
                    "label": (
                        f"{labels.get(str(item['sku_id']), str(item['sku_id']))}"
                        "退货库存尚未更新，请核对库存后重试"
                    ),
                }
            )
    return {
        "sales_units": str(sum(sales.values())),
        "sales": sales_updates,
        "sales_complete": sales_complete,
        "sales_sources": {
            f"{day}:{sku}": rows for (day, sku), rows in sales_sources.items()
        },
        "sync_issues": sync_issues,
        "returns": list(returns.values()),
        "issues": issues,
        "covered_issues": covered_issues,
        "reviewed_returns": reviewed_returns,
        "report_version_ids": sorted(report_ids),
        "report_count": len(report_ids),
        "business_report_count": len(report_types["business_report"]),
        "return_report_count": len(report_types["return_report"]),
        "latest_report_on": max(report_dates) if report_dates else None,
        "return_units": str(sum(int(item["units"]) for item in returns.values())),
    }


def prepare_stock_sync(
    projection: dict[str, Any], state: dict[str, Any], scope: dict[str, Any]
) -> dict[str, Any]:
    """Keep insufficient SKU groups pending without changing their prior facts."""
    cutoffs = state.get("snapshot_cutoffs", {}).get(str(scope["id"]), {})
    available = {
        str(item["sku_id"]): int(item["sellable"])
        for item in state["identities"]
        if str(item["scope_id"]) == str(scope["id"])
    }
    current_available = dict(available)
    manual: dict[tuple[str, str], int] = defaultdict(int)
    automatic: dict[tuple[str, str], int] = defaultdict(int)
    posted_returns: dict[str, dict[str, Any]] = {}
    for action in state["actions"]:
        if str(action["scope_id"]) != str(scope["id"]) or action["status"] != "POSTED":
            continue
        payload = action["payload"]
        if action["kind"] == "RETURN" and payload.get("report_return_key"):
            posted_returns[payload["report_return_key"]] = payload["lines"][0]
        if action["kind"] != "FULFILLMENT":
            continue
        day = (
            datetime.fromisoformat(action["occurred_at"])
            .astimezone(ZoneInfo("America/Los_Angeles"))
            .date()
            .isoformat()
        )
        target = automatic if payload.get("report_sales_key") else manual
        for line in payload["lines"]:
            target[day, str(line["sku_id"])] += int(line["units"])
    for item in projection["returns"]:
        sku = str(item["sku_id"])
        day = (
            datetime.fromisoformat(item["occurred_at"])
            .astimezone(ZoneInfo("America/Los_Angeles"))
            .date()
            .isoformat()
        )
        if item["quality"] != "QUALIFIED" or day <= cutoffs.get(f"{sku}:QUALIFIED", ""):
            continue
        previous = posted_returns.get(item["source_event_ref"], {})
        available[sku] += int(item["units"]) - (
            int(previous.get("units", 0))
            if previous.get("quality") == "QUALIFIED"
            else 0
        )
    required: dict[str, int] = defaultdict(int)
    for sale in projection["sales"]:
        day, sku = sale["business_date"], str(sale["sku_id"])
        if day > cutoffs.get(f"{sku}:QUALIFIED", ""):
            required[sku] += (
                max(0, int(sale["report_units"]) - manual[day, sku])
                - automatic[day, sku]
            )
    blocked = (
        set()
        if scope.get("sales_accounting_mode") == "FBA_REPORT_BOOK"
        else {sku for sku, units in required.items() if units > available[sku]}
    )
    labels = {
        str(item["sku_id"]): item.get("seller_sku", str(item["sku_id"]))
        for item in state["identities"]
        if str(item["scope_id"]) == str(scope["id"])
    }
    return {
        **projection,
        "sales_complete": projection.get("sales_complete", False) and not blocked,
        "sales": [
            sale for sale in projection["sales"] if str(sale["sku_id"]) not in blocked
        ],
        "issues": projection["issues"]
        + [
            {
                "code": "sales_stock_shortage",
                "sku_id": sku,
                "seller_sku": labels[sku],
                "message": "库存不足，销售未扣减",
                "pending_units": str(required[sku]),
                "available_units": str(current_available[sku]),
                "shortage_units": str(required[sku] - available[sku]),
                "reports": [
                    report
                    for sale in projection["sales"]
                    if str(sale["sku_id"]) == sku
                    and sale["business_date"] > cutoffs.get(f"{sku}:QUALIFIED", "")
                    and max(
                        0,
                        int(sale["report_units"]) - manual[sale["business_date"], sku],
                    )
                    != automatic[sale["business_date"], sku]
                    for report in projection.get("sales_sources", {}).get(
                        f"{sale['business_date']}:{sku}", []
                    )
                ],
                "label": f"{labels[sku]}：库存不足，销售入账待核",
            }
            for sku in sorted(blocked)
        ],
    }


def load_reports(
    connection: Connection, site: int, scope: dict[str, Any]
) -> list[dict[str, Any]]:
    common = """
        JOIN version_rows vr ON vr.version_id=v.id AND vr.row_state='active'
        JOIN report_dataset_scope_assignments a ON a.dataset_id=d.id
          AND a.site_id=d.site_id
        WHERE d.site_id=:site AND a.report_source_scope_id=:scope
          AND d.report_date>:cutoff
    """
    args = {
        "site": site,
        "scope": scope["report_source_scope_id"],
        "cutoff": scope["cutoff_on"],
    }
    business = (
        connection.execute(
            sa.text(
                """
        SELECT v.id version_id,d.report_date,d.report_type,vr.row_ordinal source_row,
               b.sku,b.units_ordered
        FROM daily_datasets d JOIN dataset_publications p ON p.dataset_id=d.id
        JOIN dataset_versions v ON v.id=p.version_id
        JOIN business_report_rows b ON b.version_id=v.id
    """
                + common.replace(
                    "JOIN version_rows vr ON vr.version_id=v.id",
                    "JOIN version_rows vr ON vr.id=b.version_row_id "
                    "AND vr.version_id=v.id",
                )
                + " AND d.report_type='business_report'"
            ),
            args,
        )
        .mappings()
        .all()
    )
    returned = (
        connection.execute(
            sa.text(
                """
        SELECT v.id version_id,d.report_date,d.report_type,vr.row_ordinal source_row,
               r.sku,r.return_date,r.order_id,r.asin,r.fnsku,r.quantity,
               r.detailed_disposition,r.status,r.license_plate_number
        FROM daily_datasets d JOIN dataset_publications p ON p.dataset_id=d.id
        JOIN dataset_versions v ON v.id=p.version_id
        JOIN return_report_rows r ON r.version_id=v.id
    """
                + common.replace(
                    "JOIN version_rows vr ON vr.version_id=v.id",
                    "JOIN version_rows vr ON vr.id=r.version_row_id "
                    "AND vr.version_id=v.id",
                )
                + " AND d.report_type='return_report' ORDER BY d.report_date,v.id,vr.id"
            ),
            args,
        )
        .mappings()
        .all()
    )
    return [dict(row) for row in [*business, *returned]]


def load_sales_publications(
    connection: Connection, site: int, scope: dict[str, Any]
) -> list[dict[str, str]]:
    rows = connection.execute(
        sa.text("""
            SELECT d.id,p.version_id,d.report_date
            FROM daily_datasets d JOIN dataset_publications p ON p.dataset_id=d.id
            JOIN report_dataset_scope_assignments a
              ON a.dataset_id=d.id AND a.site_id=d.site_id
            WHERE d.site_id=:site AND a.report_source_scope_id=:scope
              AND d.report_date>:cutoff AND d.report_type='business_report'
              AND p.version_id IS NOT NULL ORDER BY d.id
        """),
        {
            "site": site,
            "scope": scope["report_source_scope_id"],
            "cutoff": scope["cutoff_on"],
        },
    ).mappings()
    return [{key: str(value) for key, value in row.items()} for row in rows]
