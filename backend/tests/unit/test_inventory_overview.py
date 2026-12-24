from __future__ import annotations

from datetime import date
from io import BytesIO
from typing import Any, cast

import pytest
from app.api.errors import ApiError
from app.production.inventory_overview import (
    _effective_events,
    _historical_stock,
    _net,
    _production,
    _report_coverage,
    _report_quantity,
    periods,
    quantity,
    sheet_details,
    sheet_summary,
    sheet_workbook,
    stock_data_status,
    sum_quantities,
)
from openpyxl import load_workbook  # type: ignore[import-untyped]


@pytest.mark.parametrize("store_id", [None, 11])
@pytest.mark.parametrize(
    "as_of", ["2026-11-01", "2026-11-08", date.today().isoformat()]
)
def test_summary_read_preserves_history_version_and_details_contract(
    monkeypatch: pytest.MonkeyPatch, as_of: str, store_id: int | None
) -> None:
    from copy import deepcopy
    from types import SimpleNamespace
    from unittest.mock import MagicMock

    from app.production import inventory_overview as overview

    domestic = {"warehouse_id": "5", "owner_id": "1", "cutoff_on": "2026-11-01"}
    fba = {
        "id": "7",
        "warehouse_id": "6",
        "owner_id": "1",
        "cutoff_on": "2026-11-01",
        "report_source_scope_id": "1",
    }

    def balance(warehouse: str, units: str) -> dict[str, Any]:
        return {
            "warehouse_id": warehouse,
            "owner_id": "1",
            "sku_id": "20",
            "state": "ready",
            "on_hand_units": units,
            "qualified_units": units,
            "pending_units": "0",
            "defective_units": "0",
            "unassessed_units": "0",
            "held_units": "0",
            "reserved_units": "0",
            "free_available_units": units,
        }

    facts = {
        **production_facts(),
        "resolved_scope": {"domestic": domestic, "fba": fba},
        "report_scope_count": 1,
        "domestic_stock": {"items": [balance("5", "10")]},
        "fba_state": {
            "stock": {"items": [balance("6", "8")]},
            "identities": [{"sku_id": "20", "scope_id": "7"}],
            "scopes": [fba],
            "actions": [],
            "events": [],
            "classification_summary": {"7": {"ready": True, "items": []}},
        },
        "events": [
            {
                "id": str(i),
                "warehouse_id": w,
                "owner_id": "1",
                "sku_id": "20",
                "quality": "QUALIFIED",
                "delta_units": units,
                "document_kind": "opening",
                "document_id": str(i),
                "revision": "1",
                "reason": "FICTIONAL opening",
                "business_date": "2026-11-01",
            }
            for i, (w, units) in enumerate([("5", "10"), ("6", "8")], 1)
        ],
        "shipment_sources": [],
        "identity_changes": [],
        "occupancy_history": [],
        "transit": [],
        "settings": {
            "style_ids": [],
            "sku_alert_settings": {},
            "revision": "1",
            "can_manage": False,
        },
    }
    catalog = {
        "20": {
            "sku_id": "20",
            "style_id": "2",
            "style_code": "FICTIONAL",
            "standard_color": "Blue",
            "standard_size": "M",
            "label": "FICTIONAL-Blue-M",
            "code": "FICTIONAL-Blue-M",
            "status": "active",
            "catalog_version": "1:1",
            "store_id": "11",
            "store_attribution": "BOUND",
        }
    }
    reports = {
        **overview._unavailable_reports("fixture"),
        "business": [{"sku_id": "20", "metric_date": "2026-11-01", "units": "3"}],
        "returns": [],
        "read_from": "2026-11-01",
        "daily": {
            "latest_report_on": "2026-11-01",
            "issues": [
                {"code": "sales_pending", "sku_id": "20", "report_date": "2026-11-01"}
            ],
        },
    }
    facts["registered_transit"] = [
        {
            "sku_id": "20",
            "actual_units": "0",
            "mapped": "-1",
            "registered_units": "0",
            "fba_registered": "1",
            "received_units": "0",
            "settled_units": "0",
            "settlement_history": "0",
            "business_number": "SIM-FBA",
            "business_date": "2026-11-01",
            "reference_id": "12",
            "reference_number": "FBA-SIM-UNKNOWN",
            "revision": "1",
            "transport_status": "UNREGISTERED",
        }
    ]
    monkeypatch.setattr(overview, "load_sheet_source", lambda *_: None)
    monkeypatch.setattr(overview, "production_skus", lambda *_: catalog)
    if store_id is not None:
        catalog["21"] = {
            **catalog["20"],
            "sku_id": "21",
            "style_id": "3",
            "store_id": "12",
        }

    def scope_catalog(_engine: Any, _context: Any, selected: Any, _scope: int) -> Any:
        assert "21" not in selected
        return selected

    monkeypatch.setattr(overview, "catalog_for_report_scope", scope_catalog)
    monkeypatch.setattr(
        overview, "production_request", lambda *_, **__: deepcopy(facts)
    )
    monkeypatch.setattr(overview, "load_transit_opening", lambda *_: None)
    monkeypatch.setattr(overview, "load_workbook_metrics", lambda *_: None)
    repository = MagicMock()
    repository.inventory_days.side_effect = lambda **_: deepcopy(reports)
    monkeypatch.setattr(
        overview, "MySqlStyleAnalyticsRepository", lambda *_: repository
    )
    settings = SimpleNamespace(production_inventory_source_root="")
    context = SimpleNamespace(
        reporting_timezone="UTC", site_id=1, site_config_version_id=1, store_id=store_id
    )
    query = {
        "as_of": as_of,
        "domestic_warehouse_id": "5",
        "domestic_owner_id": "1",
        "fba_scope_id": "7",
    }
    full = overview.read_sheet(settings, context, MagicMock(), query)
    light = overview.read_sheet(
        settings, context, MagicMock(), query, include_details=False
    )
    assert sheet_summary(light, compact=True) == sheet_summary(full, compact=True)
    assert full["rows"][0]["records"] and full["daily_rows"]
    assert full["rows"][0]["records"]["transit"][0]["actual_units"] is None
    assert full["rows"][0]["values"]["transit"]["value"] is None
    assert not (
        {"records", "stock_explanation", "history_from"} & light["rows"][0].keys()
    )
    assert not (
        {"daily_rows", "daily", "coverage", "platform", "report_provenance"}
        & light.keys()
    )
    assert (
        sheet_details(full, {"metric": "domestic", "sku_id": "20"})["version"]
        == light["version"]
    )
    assert sheet_workbook(full, query)[:2] == b"PK"
    # A page keeps complete styles, uses configured IDs before quantity work,
    # and has the same source version as the unpaged export/detail path.
    original = dict(catalog["20"])
    for i in range(25):
        catalog[str(100 + i)] = {
            **original,
            "sku_id": str(100 + i),
            "style_id": str(30 + i),
            "style_code": f"STYLE-{i + 1}",
            "code": f"STYLE-{i + 1}-M",
        }
    calls: list[str] = []
    production = overview._production

    def record_production(*args: Any, **kwargs: Any) -> Any:
        calls.append(args[1])
        return production(*args, **kwargs)

    monkeypatch.setattr(overview, "_production", record_production)
    first_page = overview.read_sheet(
        settings,
        context,
        MagicMock(),
        {**query, "style_page": "1"},
        include_details=False,
    )
    assert len(calls) == len(first_page["rows"]) == 20
    assert first_page["pagination"] == {
        "page": 1,
        "page_size": 50,
        "total_pages": 2,
        "total_styles": 26,
        "total_skus": 26,
    }
    second_page = overview.read_sheet(
        settings,
        context,
        MagicMock(),
        {**query, "style_page": "2"},
        include_details=False,
    )
    assert len(second_page["rows"]) == 6
    assert not {row["sku_id"] for row in first_page["rows"]} & {
        row["sku_id"] for row in second_page["rows"]
    }
    unpaged = overview.read_sheet(
        settings, context, MagicMock(), {**query, "style_page": "2"}
    )
    assert len(unpaged["rows"]) == 26
    assert first_page["version"] == second_page["version"] == unpaged["version"]
    exported = load_workbook(
        BytesIO(sheet_workbook(unpaged, {**query, "sort": "sku", "direction": "-1"}))
    )
    labels = [
        row[5].value
        for row in exported.active.iter_rows()
        if len(row) > 5
        and isinstance(row[5].value, str)
        and row[5].value.startswith("STYLE-")
        and not row[5].value.endswith("-M")
    ]
    assert labels[0] == "STYLE-25" and labels[-1] == "STYLE-1"
    detail_scope = overview.read_sheet(
        settings,
        context,
        MagicMock(),
        {**query, "style_page": "2", "sheet_sku_ids": "100,101"},
    )
    assert {row["sku_id"] for row in detail_scope["rows"]} == {"100", "101"}
    assert detail_scope["version"] == unpaged["version"]
    facts["settings"]["style_ids"] = ["30", "54"]
    calls.clear()
    configured = overview.read_sheet(
        settings,
        context,
        MagicMock(),
        {**query, "style_page": "1"},
        include_details=False,
    )
    assert set(calls) == {"100", "124"}
    assert {row["style_id"] for row in configured["rows"]} == {"30", "54"}
    assert len(configured["display_styles"]) == 26
    all_styles = overview.read_sheet(
        settings, context, MagicMock(), query, include_details=False
    )
    grouped = sheet_summary(all_styles, styles_only=True)
    assert grouped["rows"] == [] and "pagination" not in grouped
    assert {style["style_id"] for style in grouped["style_summaries"]} == {"30", "54"}
    assert grouped["totals"] == all_styles["totals"]
    assert grouped["version"] == configured["version"]
    assert all(
        set(member["values"]) == {"available"}
        for style in grouped["style_summaries"]
        for member in style["members"]
    )
    narrowed = overview.read_sheet(
        settings,
        context,
        MagicMock(),
        {**query, "style_id": "54"},
        include_details=False,
    )
    assert {row["sku_id"] for row in narrowed["rows"]} == {"124"}
    forbidden_style = overview.read_sheet(
        settings,
        context,
        MagicMock(),
        {**query, "style_id": "2"},
        include_details=False,
    )
    assert forbidden_style["rows"] == []
    with pytest.raises(ApiError) as stale:
        overview.read_sheet(
            settings,
            context,
            MagicMock(),
            {**query, "version": "stale"},
            include_details=False,
        )
    assert cast(dict[str, Any], stale.value.detail)["code"] == "sheet_refresh_required"


def test_stock_status_marks_pending_and_missing_dates_without_changing_numbers() -> (
    None
):
    rows: list[dict[str, Any]] = [
        {"sku_id": "20", "values": {"available": quantity(39), "fba": quantity(39)}}
    ]
    daily = {
        "latest_report_on": "2026-11-25",
        "issues": [
            {"code": "sales_pending", "sku_id": "20", "report_date": "2026-11-24"},
            {"code": "sales_pending", "sku_id": "99", "report_date": "2026-11-24"},
        ],
    }
    status = stock_data_status(rows, daily, date(2026, 11, 29))
    assert status["pending_count"] == 1 and status["missing_after"] is True
    assert status["label"] == "数据截至 2026/11/25 · 待同步 1 项"
    assert rows[0]["values"]["available"]["value"] == "39"
    assert rows[0]["values"]["available"]["partial"] is True
    assert "stock_status" in sheet_summary(
        {"stock_status": status, "rows": [], "totals": {}}
    )


def test_prepared_sku_periods_preserve_missing_and_return_review_semantics() -> None:
    report: dict[str, Any] = {
        "state": "ready",
        "members": [
            {"report_type": kind, "report_date": day, "report_status": status}
            for kind in ("business_report", "return_report")
            for day, status in [
                ("2025-12-31", "published"),
                ("2026-01-01", "published"),
                ("2026-01-02", "withdrawn"),
            ]
        ],
        "unresolved": [
            {"sku_id": "20", "metric_date": "2026-01-01", "unresolved_rows": 1}
        ],
    }
    days: dict[tuple[str, str], dict[str, int]] = {
        ("20", "2025-12-31"): {"units": 3, "returns": 1},
        ("20", "2026-01-01"): {"units": 5, "returns": 2},
        ("21", "2026-01-01"): {"units": 90, "returns": 40},
    }
    for start, end in [("2025-12-31", "2026-01-01"), ("2026-01-02", "2026-01-02")]:
        span: dict[str, Any] = {"start": start, "end": end}
        for sku in ("20", "21", "22"):
            scoped: dict[str, Any] = {
                **report,
                "unresolved": [r for r in report["unresolved"] if r["sku_id"] == sku],
            }
            sku_days = {key: value for key, value in days.items() if key[0] == sku}
            for metric in ("units", "returns"):
                assert _report_quantity(
                    scoped,
                    sku_days,
                    sku,
                    span,
                    metric,
                    coverage=_report_coverage(report, span, metric),
                ) == _report_quantity(report, days, sku, span, metric)


def test_summary_preserves_quantities_states_and_version_without_detail_payload() -> (
    None
):
    original: dict[str, Any] = {
        "version": "same-source-version",
        "totals": {"available": quantity("454")},
        "rows": [
            {
                "sku_id": "20",
                "values": {"available": quantity(state="not_ready")},
                "records": {"stock": [{"id": "123"}]},
                "stock_explanation": {"fba": {}},
                "history_from": {"fba": "2026-09-23"},
            }
        ],
        "daily_rows": [{"sku_id": "20", "date": "2026-10-01"}],
    }
    result = sheet_summary(original)
    assert result["version"] == original["version"]
    assert result["totals"] == original["totals"]
    assert result["rows"][0]["values"] == original["rows"][0]["values"]
    assert "records" not in result["rows"][0] and "daily_rows" not in result
    assert original["rows"][0]["records"] and original["daily_rows"]
    original["rows"][0].update(
        style_id="7",
        style_code="SIM-7",
        sku="SIM-7-Blue-M",
        standard_color="Blue",
        standard_size="M",
        alert={"level": "unknown"},
    )
    original["rows"].append(
        {
            **original["rows"][0],
            "sku_id": "21",
            "sku": "SIM-7-Blue-L",
            "standard_size": "L",
            "values": {"available": quantity("9007199254740993")},
        }
    )
    styles = sheet_summary(original, styles_only=True)
    style = styles["style_summaries"][0]
    assert style["sku_count"] == 2 and style["style_id"] == "7"
    assert style["values"]["available"]["value"] is None
    assert style["values"]["available"]["known_units"] == "9007199254740993"
    assert {member["sku_id"] for member in style["members"]} == {"20", "21"}
    packed = sheet_summary(original, styles_only=True, compact=True)
    packed_style = packed["style_summaries"][0]
    assert (
        packed["quantity_pool"][packed_style["values"]["available"]]
        == style["values"]["available"]
    )


def test_compact_summary_preserves_quantities_and_source_metadata() -> None:
    values: dict[str, Any] = {
        "zero": quantity("0"),
        "missing": quantity(state="missing_report", reason="missing report"),
        "large": quantity("9007199254740993"),
        "partial": {
            **quantity("12", "partial", reason="partial report"),
            "evidence": {"label": "source", "units": "15"},
        },
    }
    original: dict[str, Any] = {
        "version": "unchanged",
        "rows": [{"sku_id": "1", "values": values}, {"sku_id": "2", "values": values}],
        "totals": values,
    }
    packed = sheet_summary(original, compact=True)
    assert len(packed["quantity_pool"]) == len(values)
    for row in packed["rows"]:
        assert {
            key: packed["quantity_pool"][index] for key, index in row["values"].items()
        } == values
    assert {
        key: packed["quantity_pool"][index] for key, index in packed["totals"].items()
    } == values
    assert packed["version"] == original["version"]
    assert original["rows"][0]["values"] == values


def production_facts() -> dict[str, Any]:
    return {
        "orders": [
            {
                "id": "1",
                "business_number": "FICTIONAL-100",
                "business_date": "2026-11-07",
                "revision": "3",
                "receipt_warehouse_id": "5",
                "receipt_owner_id": "1",
                "production_completion_state": "OPEN",
                "lines": [
                    {
                        "id": "10",
                        "sku_id": "20",
                        "expected_units": "100",
                        "produced_units": "60",
                        "received_units": "20",
                        "production_direct_units": "10",
                        "tracking_state": "OPEN",
                    }
                ],
            }
        ],
        "production_revisions": [],
        "stock_sources": [
            {
                "id": "2",
                "status": "POSTED",
                "kind": "IN",
                "business_date": "2026-11-08",
                "line_items": [
                    {
                        "purpose": "PRODUCTION_RECEIPT",
                        "production_allocations": [
                            {"order_line_id": "10", "units": "20"}
                        ],
                    }
                ],
            }
        ],
        "order_shipments": [
            {"order_line_id": "10", "units": "10", "business_date": "2026-11-08"}
        ],
    }


def test_manual_production_status_is_visible_in_details_without_changing_totals() -> (
    None
):
    facts = production_facts()
    facts["orders"][0]["lines"][0]["production_status"] = "车缝 · 缺料"
    values, records = _production(facts, "20", date(2026, 11, 8), date(2026, 11, 8))
    assert values["production.pending"]["value"] == "40"
    assert values["production.pendingReceipt"]["value"] == "30"
    assert records[0]["production_status"] == "车缝 · 缺料"
    sheet: dict[str, Any] = {
        "version": "labels-1",
        "report_provenance": {},
        "rows": [
            {
                "sku_id": "20",
                "style_id": "2",
                "sku": "QA-SKU",
                "values": values,
                "records": {"production": records},
                "stock_explanation": {"fba": {}},
                "production_statuses": [
                    {
                        "order_id": "1",
                        "order_number": "FICTIONAL-100",
                        "status": "车缝 · 缺料",
                    }
                ],
            }
        ],
    }
    grouped = sheet_details(sheet, {"metric": "production.pending", "style_id": "2"})
    assert grouped["columns"][-1] == "生产状态"
    assert grouped["rows"][0]["cells"][-1] == "车缝 · 缺料"
    detail = sheet_details(sheet, {"metric": "production.pending", "sku_id": "20"})
    assert (
        detail["rows"][0]["cells"][detail["columns"].index("生产状态")] == "车缝 · 缺料"
    )
    assert detail["total"]["value"] == "40"


def test_production_receipt_and_direct_are_each_deducted_once() -> None:
    facts = production_facts()
    values, records = _production(facts, "20", date(2026, 11, 9), date(2026, 11, 9))
    assert values["production.pending"]["value"] == "40"
    assert values["production.pendingReceipt"]["value"] == "30"
    assert records[0]["production.received"] == "20"
    assert records[0]["production_direct_units"] == "10"


def test_evidence_totals_preserve_unknown_actual_balance() -> None:
    values: list[Any] = [
        quantity(state="not_ready", evidence={"label": "接收累计", "units": "8"}),
        quantity(state="not_ready", evidence={"label": "接收累计", "units": "-1"}),
    ]
    total = sum_quantities(values)
    assert total["value"] is None
    assert total["evidence"] == {"label": "接收累计", "units": "7"}


def test_closing_preserves_produced_goods_and_unknown_is_not_zero() -> None:
    facts = production_facts()
    line = facts["orders"][0]["lines"][0]
    line["tracking_state"] = "CLOSED"
    line["closed_units"] = "90"
    values, _ = _production(facts, "20", date(2026, 11, 9), date(2026, 11, 9))
    assert values["production.pending"]["value"] == "0"
    assert values["production.pendingReceipt"]["value"] == "30"
    line["produced_units"] = None
    values, _ = _production(facts, "20", date(2026, 11, 9), date(2026, 11, 9))
    assert values["production.pendingReceipt"]["value"] is None
    assert values["production.completed"]["unknown_count"] == 1


def test_completed_balances_exit_without_writing_completion_decision() -> None:
    facts = production_facts()
    facts["orders"][0]["lines"][0]["produced_units"] = "100"
    facts["stock_sources"][0]["line_items"][0]["production_allocations"][0]["units"] = (
        "90"
    )
    values, records = _production(facts, "20", date(2026, 11, 9), date(2026, 11, 9))
    assert records == []
    assert values["production.ordered"]["value"] == "0"
    assert facts["orders"][0]["production_completion_state"] == "OPEN"


@pytest.mark.parametrize("today", [date(2026, 11, 12), date(2026, 11, 13)])
def test_today_stock_excludes_later_effective_dispatch_and_survives_rollover(
    today: date,
) -> None:
    scope: dict[str, Any] = {
        "warehouse_id": "5",
        "owner_id": "1",
        "cutoff_on": "2026-11-01",
    }
    stock: dict[str, Any] = {
        "items": [
            {
                "sku_id": "20",
                "owner_id": "1",
                "state": "ready",
                "on_hand_units": "8",
                "qualified_units": "8",
                "free_available_units": "8",
                "held_units": "0",
                "reserved_units": "0",
            }
        ]
    }
    base: dict[str, Any] = {
        "warehouse_id": "5",
        "owner_id": "1",
        "sku_id": "20",
        "quality": "QUALIFIED",
    }
    effective: list[Any] = [
        {**base, "business_date": "2026-11-12", "delta_units": "24"},
        {**base, "business_date": "2026-11-13", "delta_units": "-16"},
    ]
    values, records = _historical_stock(
        {"fba_state": {}},
        stock,
        scope,
        "20",
        date(2026, 11, 12),
        today,
        effective,
        set(),
    )
    assert values["on_hand_units"]["value"] == "24"
    assert values["free_available_units"]["value"] == "24"
    assert {r["business_date"] for r in records} == {"2026-11-12"}
    next_day, _ = _historical_stock(
        {"fba_state": {}},
        stock,
        scope,
        "20",
        date(2026, 11, 13),
        date(2026, 11, 13),
        effective,
        set(),
    )
    assert next_day["on_hand_units"]["value"] == "8"


def test_other_scope_future_event_keeps_today_occupancy_balance() -> None:
    values, _ = _historical_stock(
        {"fba_state": {}},
        {
            "items": [
                {
                    "sku_id": "20",
                    "owner_id": "1",
                    "state": "ready",
                    "on_hand_units": "8",
                    "free_available_units": "5",
                    "held_units": "3",
                }
            ]
        },
        {"warehouse_id": "5", "owner_id": "1", "cutoff_on": "2026-11-01"},
        "20",
        date(2026, 11, 12),
        date(2026, 11, 12),
        [
            {
                "warehouse_id": "6",
                "owner_id": "1",
                "sku_id": "20",
                "quality": "QUALIFIED",
                "business_date": "2026-11-13",
                "delta_units": "9",
            }
        ],
        set(),
    )
    assert values["free_available_units"]["value"] == "5"
    assert values["held_units"]["value"] == "3"


def test_stock_correction_moves_effective_contribution_across_days() -> None:
    base: dict[str, Any] = {
        "warehouse_id": "5",
        "owner_id": "1",
        "sku_id": "20",
        "quality": "QUALIFIED",
        "document_kind": "stock",
        "document_id": "2",
        "reason": "FICTIONAL",
    }
    facts: dict[str, Any] = {
        "events": [
            {
                **base,
                "id": "1",
                "revision": "2",
                "business_date": "2026-11-07",
                "delta_units": "10",
            },
            {
                **base,
                "id": "2",
                "revision": "3",
                "business_date": "2026-11-08",
                "delta_units": "-10",
            },
            {
                **base,
                "id": "3",
                "revision": "3",
                "business_date": "2026-11-08",
                "delta_units": "8",
            },
        ],
        "stock_sources": [{"id": "2", "business_date": "2026-11-08", "revision": "3"}],
        "shipment_sources": [],
        "identity_changes": [],
        "fba_state": {},
    }
    rows, unavailable = _effective_events(facts)
    assert not unavailable
    assert len(rows) == 1
    assert rows[0]["delta_units"] == "8"
    assert rows[0]["business_date"] == "2026-11-08"


@pytest.mark.parametrize("source_kind", ["REPORT", "MANUAL"])
def test_dated_receipt_correction_preserves_both_business_days(
    source_kind: str,
) -> None:
    facts: dict[str, Any] = {
        "stock_sources": [],
        "shipment_sources": [],
        "identity_changes": [],
        "events": [],
        "fba_state": {
            "scopes": [{"id": "1", "warehouse_id": "2", "owner_id": "1"}],
            "events": [],
        },
    }
    for event_id, day, units, parent in [
        ("10", "2026-10-22", "8", None),
        ("11", "2026-10-25", "-1", "10"),
    ]:
        facts["events"].append(
            {
                "document_kind": "fba_receipt",
                "document_id": event_id,
                "warehouse_id": "2",
                "owner_id": "1",
                "sku_id": "5",
                "business_date": day,
                "delta_units": units,
                "quality": "QUALIFIED",
            }
        )
        facts["fba_state"]["events"].append(
            {
                "id": event_id,
                "scope_id": "1",
                "sku_id": "5",
                "units": units,
                "source_kind": source_kind,
                "business_date": day,
                "time_precision": "TIMESTAMP",
                "occurred_at": day + "T07:00:00Z",
                "correction_of": parent,
            }
        )
    effective, unavailable = _effective_events(facts)
    assert not unavailable
    assert sum(int(row["delta_units"]) for row in effective) == 7
    assert (
        sum(
            int(row["delta_units"])
            for row in effective
            if row["business_date"] < "2026-10-25"
        )
        == 8
    )
    facts["fba_state"]["events"][0].pop("occurred_at")
    assert _effective_events(facts)[1] == {("2", "1", "5")}


def test_complete_calendar_periods_and_cross_year_week() -> None:
    result = periods(date(2026, 1, 1))
    assert result["week"]["current"] == {"start": "2025-12-29", "end": "2026-01-01"}
    assert result["month"]["current"] == {"start": "2025-12-01", "end": "2025-12-31"}
    assert result["quarter"]["previous"] == {"start": "2025-07-01", "end": "2025-09-30"}
    assert result["year"]["previous"] == {"start": "2024-01-01", "end": "2024-12-31"}


def test_missing_report_zero_and_event_date_completeness_are_distinct() -> None:
    reports: dict[str, Any] = {
        "state": "ready",
        "members": [
            {
                "report_type": "business_report",
                "report_date": "2026-11-08",
                "report_status": "published",
            },
            {
                "report_type": "return_report",
                "report_date": "2026-11-09",
                "report_status": "published",
            },
        ],
    }
    span: dict[str, Any] = {"start": "2026-11-08", "end": "2026-11-08"}
    units = _report_quantity(reports, {}, "20", span, "units")
    assert units["value"] == "0" and units["state"] == "ready"
    returns = _report_quantity(
        reports,
        {("20", "2026-11-08"): {"units": 0, "returns": 3}},
        "20",
        span,
        "returns",
    )
    net = _net(units, returns)
    assert net["value"] == "-3" and net["state"] == "indeterminate"
    reports["members"][0]["report_status"] = "missing"
    assert _report_quantity(reports, {}, "20", span, "units")["value"] is None


def test_partial_totals_keep_known_quantity_and_unknown_count() -> None:
    total = sum_quantities([quantity("9007199254740993"), quantity(state="not_ready")])
    assert total["value"] is None
    assert total["known_units"] == "9007199254740993"
    assert total["unknown_count"] == 1


def test_blocked_platform_identity_does_not_become_observed_zero() -> None:
    reports: dict[str, Any] = {
        "state": "ready",
        "blocked_sku_ids": ["20"],
        "members": [
            {
                "report_type": "business_report",
                "report_date": "2026-11-08",
                "report_status": "published",
            }
        ],
    }
    result = _report_quantity(
        reports, {}, "20", {"start": "2026-11-08", "end": "2026-11-08"}, "units"
    )
    assert result["value"] is None
    assert result["state"] == "identity_pending"


def test_explicit_fba_zero_history_and_other_warehouse_gap_are_separate() -> None:
    scope: dict[str, Any] = {
        "id": "1",
        "warehouse_id": "1",
        "owner_id": "1",
        "cutoff_on": "2026-10-01",
        "simulated": True,
    }
    facts: dict[str, Any] = {
        "fba_state": {"identities": [{"scope_id": "1", "sku_id": "20"}]}
    }
    stock: dict[str, Any] = {
        "items": [
            {"sku_id": "20", "owner_id": "1", "state": "ready", "on_hand_units": "0"}
        ]
    }
    values, _ = _historical_stock(
        facts,
        stock,
        scope,
        "20",
        date(2026, 10, 15),
        date(2026, 11, 9),
        [],
        {("5", "1", "20")},
    )
    assert values["on_hand_units"]["value"] == "0"
    assert values["on_hand_units"]["state"] == "ready"


@pytest.mark.parametrize("warehouse_name", ["合成武汉共用仓", None])
def test_xlsx_preserves_large_integers_missing_state_and_literal_identifiers(
    warehouse_name: str | None,
) -> None:
    values: dict[str, Any] = {
        "production.pending": quantity("9007199254740993"),
        "available": quantity("0"),
        "domestic": quantity("42"),
        "removed": quantity(state="not_connected", reason="无可靠来源"),
        "week.units": quantity(state="missing_report"),
        "week.previous.units": quantity("0"),
        "transit": quantity(
            state="unknown",
            reason="实际发出日期及后续验收待补",
            evidence={"label": "待核接收", "units": "152"},
        ),
        "dispatched": quantity(
            state="unknown",
            evidence={"label": "已发资料", "units": "601"},
        ),
    }
    sheet: dict[str, Any] = {
        "rows": [
            {
                "sku_id": "20",
                "style_id": "2",
                "style_code": "=STYLE",
                "sku": "=SKU",
                "values": values,
                "alert": {"level": "sold-out", "threshold": "20", "replenish": False},
            }
        ],
        "totals": values,
        "as_of": "2026-11-09",
        "cumulative_from": "2026-11-08",
        "periods": periods(date(2026, 11, 9)),
        "application_version": "1.2.4",
        "version": "source-version",
        "reporting_timezone": "America/Los_Angeles",
        "filter": {},
        "resolved_scope": {"domestic": {"warehouse_name": warehouse_name}},
        "catalog_version": ["8:8"],
        "report_provenance": {},
        "coverage": [],
        "settings": {"sku_alert_settings": {}},
    }
    raw = sheet_workbook(
        sheet,
        {
            "columns": (
                "production.pending,available,sku,removed,week.unitsMom,"
                "transit,dispatched,domestic"
            ),
            "expanded_styles": "2",
        },
    )
    book = load_workbook(BytesIO(raw))
    ws = book["库存变动总表"]
    assert ws.cell(5, 1).value == "9007199254740993"
    assert ws.cell(5, 3).value == "=SKU" and ws.cell(5, 3).data_type == "s"
    assert ws.cell(5, 4).comment and "无可靠来源" in ws.cell(5, 4).comment.text
    assert ws.cell(6, 1).value == ws.cell(5, 1).value
    assert ws.cell(5, 5).value is None
    assert ws.cell(5, 5).comment
    assert ws.cell(3, 6).value == "待核接收"
    assert ws.cell(3, 7).value == "装箱已发"
    assert ws.cell(5, 6).value == 152 and ws.cell(5, 6).data_type == "n"
    assert ws.cell(5, 7).value == 601 and ws.cell(5, 7).data_type == "n"
    assert ws.cell(5, 6).comment and "待补" in ws.cell(5, 6).comment.text
    assert ws.cell(5, 2).value == 0 and "售罄" not in ws.cell(5, 2).number_format

    assert ws.cell(3, 8).value == (warehouse_name or "国内仓")
    assert ws.cell(5, 8).value == 42


def test_catalog_missing_stock_defaults_zero_but_not_unavailable_history() -> None:
    scope: dict[str, Any] = {
        "warehouse_id": "5",
        "owner_id": "1",
        "cutoff_on": "2026-11-04",
    }
    args: tuple[Any, ...] = (
        {},
        {"items": []},
        scope,
        "20",
        date(2026, 11, 10),
        date(2026, 11, 10),
        [],
        set(),
    )
    values, records = _historical_stock(*args, catalog_default_zero=True)
    assert all(v["value"] == "0" and v["state"] == "ready" for v in values.values())
    assert records == []
    before, _ = _historical_stock(
        {},
        {"items": []},
        scope,
        "20",
        date(2026, 11, 3),
        date(2026, 11, 10),
        [],
        set(),
        catalog_default_zero=True,
    )
    assert before["on_hand_units"]["value"] is None
    assert before["on_hand_units"]["state"] == "history_unavailable"
    broken, _ = _historical_stock(
        {},
        {"items": []},
        scope,
        "20",
        date(2026, 11, 10),
        date(2026, 11, 10),
        [],
        {("5", "1", "20")},
        catalog_default_zero=True,
    )
    assert broken["on_hand_units"]["value"] is None
    unapproved, _ = _historical_stock(*args)
    assert unapproved["on_hand_units"]["value"] is None


def test_catalog_zero_does_not_replace_explicit_unknown_inventory() -> None:
    scope: dict[str, Any] = {
        "warehouse_id": "5",
        "owner_id": "1",
        "cutoff_on": "2026-11-04",
    }
    stock: dict[str, Any] = {
        "items": [
            {
                "sku_id": "20",
                "owner_id": "1",
                "state": "not_ready",
                "on_hand_units": None,
                "missing": "source could not be verified",
            }
        ]
    }
    values, _ = _historical_stock(
        {},
        stock,
        scope,
        "20",
        date(2026, 11, 10),
        date(2026, 11, 10),
        [],
        set(),
        catalog_default_zero=True,
    )
    assert values["on_hand_units"]["value"] is None
    assert values["on_hand_units"]["reason"] == "source could not be verified"


@pytest.mark.parametrize("sku_id", ["", "equal"])
def test_comparison_detail_shows_both_periods_and_filters_only_both_zero(
    sku_id: Any,
) -> None:
    rows: list[Any] = []
    for sku, now, prior in [
        ("zero", 0, 0),
        ("equal", 5, 5),
        ("up", 2, 0),
        ("down", 0, 1),
        ("unknown", None, 0),
    ]:
        rows.append(
            {
                "sku_id": sku,
                "style_id": "1",
                "sku": "SIM-" + sku,
                "values": {
                    "week.returns": quantity(now),
                    "week.previous.returns": quantity(prior),
                },
            }
        )
    rows.append(
        {
            "sku_id": "outside",
            "style_id": "2",
            "sku": "SIM-other-style",
            "values": {
                "week.returns": quantity(99),
                "week.previous.returns": quantity(99),
            },
        }
    )
    source: dict[str, Any] = {
        "version": "same-version",
        "rows": rows,
        "report_provenance": {},
    }
    query: dict[str, Any] = {
        "metric": "week.returnsMom",
        "style_id": "1",
        "page_size": "2",
    }
    if sku_id:
        query["sku_id"] = sku_id
    detail = sheet_details(source, query)
    assert detail["version"] == "same-version"
    assert detail["columns"] == ["SKU", "本期", "上期", "增减"]
    if sku_id:
        assert detail["grouped"] is False
        assert detail["rows"][0]["cells"] == ["SIM-equal", "5", "5", "0"]
        assert [q["value"] for q in detail["comparison_totals"]] == ["5", "5", "0"]
    else:
        assert detail["total_rows"] == 4
        assert [r["sku_id"] for r in detail["rows"]] == ["equal", "up"]
        second = sheet_details(source, {**query, "page": "2"})
        assert [r["sku_id"] for r in second["rows"]] == ["down", "unknown"]
        assert second["rows"][0]["cells"] == ["SIM-down", "0", "1", "-1"]
        assert second["rows"][1]["cells"] == ["SIM-unknown", None, "0", None]
        assert detail["comparison_totals"][0]["value"] is None
        assert detail["comparison_totals"][1]["value"] == "6"
        assert detail["comparison_totals"][2]["value"] is None
        assert second["comparison_totals"] == detail["comparison_totals"]


def test_production_plan_is_separate_from_demand_and_does_not_allocate_stock() -> None:
    facts = production_facts()
    facts["orders"][0]["lines"][0]["planned_production_units"] = "70"
    values, records = _production(facts, "20", date(2026, 11, 8), date(2026, 11, 8))
    assert values["production.pending"]["value"] == "10"
    assert records[0]["production.ordered"] == "100"
    assert records[0]["production.planned"] == "70"
    assert facts["orders"][0]["lines"][0]["expected_units"] == "100"


def test_compact_quantity_pool_keeps_scalar_types_and_nested_evidence() -> None:
    values = {
        "bool": quantity("1", marker=True),
        "integer": quantity("1", marker=1),
        "nested": quantity("1", evidence={"label": "SIM", "units": "1"}),
    }
    result = sheet_summary(
        {"rows": [{"values": values}], "totals": values}, compact=True
    )
    assert len(result["quantity_pool"]) == 3
    for name, index in result["rows"][0]["values"].items():
        assert result["quantity_pool"][index] == values[name]
        if name != "nested":
            assert type(result["quantity_pool"][index]["marker"]) is type(
                values[name]["marker"]
            )


def test_summary_http_response_preserves_json_quantity_contract(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import json
    from types import SimpleNamespace

    from app.api.production import overview_sheet
    from app.production import inventory_overview
    from starlette.responses import JSONResponse

    values = {
        "zero": quantity("0"),
        "unknown": quantity(),
        "large": quantity("9007199254740993"),
        "partial": quantity("2", "partial", reason="SIM 中文"),
    }
    sheet = {
        "version": "SIM-current-source",
        "rows": [{"sku_id": "1", "values": values}],
        "totals": values,
    }
    monkeypatch.setattr(inventory_overview, "read_sheet", lambda *args, **kw: sheet)
    request = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(settings=None)),
        query_params={"summary": "1", "compact": "1"},
    )
    result = overview_sheet(cast(Any, request), cast(Any, None), cast(Any, None))
    assert isinstance(result, JSONResponse)
    assert json.loads(bytes(result.body)) == sheet_summary(sheet, compact=True)
    request.query_params = {"summary": "1", "style_page": "2", "totals_only": "1"}
    calls: list[dict[str, str]] = []

    def totals_source(*args: Any, **kw: Any) -> Any:
        calls.append(args[3])
        return sheet

    monkeypatch.setattr(inventory_overview, "read_sheet", totals_source)
    result = overview_sheet(cast(Any, request), cast(Any, None), cast(Any, None))
    assert isinstance(result, JSONResponse)
    assert json.loads(bytes(result.body)) == {
        "version": sheet["version"],
        "totals": values,
    }
    assert "style_page" not in calls[0]


def test_style_pages_rank_all_matching_styles_without_splitting_skus() -> None:
    from app.production.inventory_overview import _sheet_style_page, quantity

    rows = [
        {
            "style_id": str(i),
            "style_code": f"STYLE-{i}",
            "sku_id": f"{i}-{j}",
            "sku": f"STYLE-{i}-{j}",
            "values": {"available": quantity(None if i == 30 else i)},
        }
        for i in range(1, 31)
        for j in range(2)
    ]
    page, info = _sheet_style_page(rows, {"sort": "available", "direction": "-1"}, 1)
    assert info == {
        "page": 1,
        "page_size": 50,
        "total_pages": 2,
        "total_styles": 30,
        "total_skus": 60,
    }
    assert {row["style_id"] for row in page} == {str(i) for i in range(10, 30)}
    assert len(page) == 40
    last, info = _sheet_style_page(rows, {"sort": "available", "direction": "-1"}, 9)
    assert info["page"] == 2
    assert "30" in {row["style_id"] for row in last}
    assert not {row["sku_id"] for row in page} & {row["sku_id"] for row in last}


def test_one_large_style_is_bounded_and_every_sku_occurs_once() -> None:
    from app.production.inventory_overview import _bounded_sheet_page

    groups = {"1": [str(i) for i in range(1, 557)]}
    all_ids: list[str] = []
    for page in range(1, 13):
        ids, info = _bounded_sheet_page(groups, ["1"], page)
        assert len(ids) <= 50
        assert info["total_pages"] == 12 and info["total_skus"] == 556
        all_ids.extend(ids)
    assert len(all_ids) == len(set(all_ids)) == 556


@pytest.mark.parametrize("book", [True, False])
def test_historical_signed_fba_is_known_only_for_enabled_ledger(book: bool) -> None:
    mode = "FBA_REPORT_BOOK" if book else "STRICT"
    scope = {
        "id": "1",
        "warehouse_id": "2",
        "owner_id": "1",
        "cutoff_on": "2026-10-01",
        "simulated": True,
        "sales_accounting_mode": mode,
    }
    original = {
        "sku_id": "20",
        "owner_id": "1",
        "state": "ready",
        "on_hand_units": "-1",
        "quantity_policy": "FBA_REPORT_BOOK" if book else "NON_NEGATIVE",
        "held_units": "0",
        "reserved_units": "0",
    }
    records = [
        {
            "sku_id": "20",
            "warehouse_id": "2",
            "owner_id": "1",
            "business_date": "2026-11-06",
            "quality": "QUALIFIED",
            "delta_units": "-1",
        }
    ]
    facts = {"fba_state": {"identities": [{"scope_id": "1", "sku_id": "20"}]}}
    values, _ = _historical_stock(
        facts,
        {"items": [original]},
        scope,
        "20",
        date(2026, 11, 6),
        date(2026, 12, 16),
        records,
        set(),
    )
    assert values["on_hand_units"]["value"] == ("-1" if book else None)
    assert values["free_available_units"]["value"] == ("0" if book else None)


def test_sheet_exposes_deficit_even_when_other_sku_offsets_total() -> None:
    rows = [
        {"sku_id": "1", "book_deficit_units": "2", "values": {}},
        {"sku_id": "2", "book_deficit_units": "0", "values": {}},
    ]
    result = stock_data_status(
        rows, {"latest_report_on": "2026-11-06", "issues": []}, date(2026, 11, 6)
    )
    assert result["negative_sku_count"] == 1 and result["book_deficit_units"] == "2"
    assert "缺口2件" in result["label"]
