"""Explicit report-row conclusions, separate from physical return events."""

# ruff: noqa: RUF001 -- User-facing Chinese punctuation.
import hashlib
import json
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.api.errors import ApiError


def fingerprint(row: dict[str, Any], scope_id: str, sku_id: str) -> str:
    values = [
        scope_id,
        sku_id,
        *[
            row.get(key)
            for key in (
                "version_id",
                "source_row",
                "report_date",
                "sku",
                "return_date",
                "order_id",
                "asin",
                "fnsku",
                "quantity",
                "status",
                "detailed_disposition",
                "license_plate_number",
            )
        ],
    ]
    return hashlib.sha256(
        json.dumps(values, default=str, ensure_ascii=False).encode()
    ).hexdigest()


def has_receipt(
    actions: list[dict[str, Any]], scope: str, sku: str, order: str
) -> bool:
    return any(
        str(action["scope_id"]) == scope
        and action["kind"] == "RETURN"
        and action["status"] == "POSTED"
        and any(
            str(line["sku_id"]) == sku and line.get("customer_order_ref") == order
            for line in action["payload"].get("lines", [])
        )
        for action in actions
    )


def load_reviews(connection: Connection, site: int, scope: str) -> list[dict[str, Any]]:
    return [
        dict(row)
        for row in connection.execute(
            text("""
        SELECT r.* FROM fba_return_reviews r WHERE r.site_id=:site AND r.scope_id=:scope
        AND NOT EXISTS(SELECT 1 FROM fba_return_reviews n WHERE n.site_id=r.site_id
          AND n.scope_id=r.scope_id AND n.version_id=r.version_id
          AND n.source_row=r.source_row AND n.revision>r.revision)
        ORDER BY r.id
    """),
            {"site": site, "scope": scope},
        ).mappings()
    ]


def operation_result(row: dict[str, Any]) -> dict[str, Any]:
    return {
        **{
            key: str(row[key])
            for key in (
                "id",
                "scope_id",
                "version_id",
                "source_row",
                "revision",
                "decision",
                "reason",
                "actor_id",
                "operation_token",
                "source_fingerprint",
                "created_at",
            )
        },
        "inventory_delta": "0",
    }


def find_operation(
    connection: Connection, site: int, actor: int, token: str
) -> dict[str, Any] | None:
    row = (
        connection.execute(
            text(
                "SELECT * FROM fba_return_reviews WHERE site_id=:site "
                "AND actor_id=:actor AND operation_token=:token"
            ),
            {"site": site, "actor": actor, "token": token},
        )
        .mappings()
        .first()
    )
    return dict(row) if row else None


def save_review(
    connection: Connection,
    *,
    site: int,
    actor: int,
    scope: str,
    token: str,
    body: dict[str, Any],
    row: dict[str, Any],
    sku: str,
    actions: list[dict[str, Any]],
) -> dict[str, Any]:
    source = fingerprint(row, scope, sku)
    if body.get("source_fingerprint") != source:
        raise ApiError(
            409, "fba_return_source_changed", "原报告或商品身份已变化，请重新核对。"
        )
    decision, supplied_reason = body.get("decision"), body.get("reason")
    reason = supplied_reason.strip() if isinstance(supplied_reason, str) else ""
    if decision not in {"NOT_RECEIVED", "REOPEN"} or not 1 <= len(reason) <= 2000:
        raise ApiError(
            422, "fba_return_review_invalid", "请选择未入库或重新待核，并填写本次依据。"
        )
    if (
        str(row["status"]).strip().casefold()
        not in {"reimbursed", "immediate_liquidation"}
        or int(row["quantity"]) <= 0
    ):
        raise ApiError(
            409,
            "fba_return_review_ineligible",
            "该状态不能按本入口确认未入库，请保留待核。",
        )
    if decision == "NOT_RECEIVED" and has_receipt(actions, scope, sku, row["order_id"]):
        raise ApiError(
            409,
            "fba_return_already_received",
            "已有实际退回记录，请核对原入账，不能标为未入库。",
        )
    previous = connection.execute(
        text(
            "SELECT revision FROM fba_return_reviews WHERE site_id=:site "
            "AND scope_id=:scope AND version_id=:version AND source_row=:row "
            "ORDER BY revision DESC LIMIT 1"
        ),
        {
            "site": site,
            "scope": scope,
            "version": row["version_id"],
            "row": row["source_row"],
        },
    ).scalar()
    revision = int(previous or 0)
    if str(body.get("expected_revision")) != str(revision):
        raise ApiError(
            409, "fba_return_review_stale", "核对记录已更新，请重新读取后办理。"
        )
    request_hash = hashlib.sha256(
        json.dumps(body, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()
    connection.execute(
        text("""
        INSERT INTO fba_return_reviews(
          site_id,scope_id,version_id,source_row,source_fingerprint,
          decision,revision,reason,actor_id,operation_token,request_hash,created_at)
        VALUES(:site,:scope,:version,:row,:source,:decision,:revision,
          :reason,:actor,:token,:request_hash,:created)
    """),
        {
            "site": site,
            "scope": scope,
            "version": row["version_id"],
            "row": row["source_row"],
            "source": source,
            "decision": decision,
            "revision": revision + 1,
            "reason": reason,
            "actor": actor,
            "token": token,
            "request_hash": request_hash,
            "created": datetime.now(UTC).replace(tzinfo=None),
        },
    )
    saved = find_operation(connection, site, actor, token)
    assert saved is not None
    return operation_result(saved)
