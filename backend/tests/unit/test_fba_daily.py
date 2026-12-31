from datetime import date
from typing import Any

from app.production.fba_daily import prepare_stock_sync, report_projection
from app.production.fba_receipts import prepare_receipt_decisions

SCOPE: dict[str, Any] = {"id": "1", "cutoff_on": "2026-10-01"}
IDENTITIES: list[Any] = [
    {
        "scope_id": "1",
        "sku_id": "2",
        "seller_sku": "TEST-SKU",
        "tracked": True,
        "asin": "ASIN",
        "fnsku": "FN",
    }
]


def returned(**changes: Any) -> Any:
    return {
        "version_id": 1,
        "report_date": "2026-11-04",
        "source_row": 2,
        "report_type": "return_report",
        "sku": "TEST-SKU",
        "quantity": 1,
        "status": "Unit returned to inventory",
        "license_plate_number": "LPN1",
        "order_id": "ORDER1",
        "asin": "ASIN",
        "fnsku": "FN",
        "return_date": "2026-11-04T03:00:00-08:00",
        "detailed_disposition": "",
        **changes,
    }


def project(rows: Any, actions: Any = None) -> Any:
    return report_projection(rows, SCOPE, IDENTITIES, actions or [])


def test_non_receipt_conclusion_removes_only_exact_source_issue_without_stock() -> None:
    from app.production.fba_return_reviews import fingerprint

    row = returned(status="Reimbursed")
    review = {
        "version_id": 1,
        "source_row": 2,
        "source_fingerprint": fingerprint(row, "1", "2"),
        "decision": "NOT_RECEIVED",
        "revision": 1,
        "reason": "SIM reimbursed, not received",
        "actor_id": 1,
        "created_at": "2026-12-30",
    }
    result = report_projection([row], SCOPE, IDENTITIES, [], return_reviews=[review])
    assert result["issues"] == []
    assert result["returns"] == []
    assert result["reviewed_returns"][0]["decision"] == "NOT_RECEIVED"
    revised = report_projection(
        [returned(status="Reimbursed", quantity=2)],
        SCOPE,
        IDENTITIES,
        [],
        return_reviews=[review],
    )
    assert revised["issues"][0]["code"] == "return_status"
    assert revised["reviewed_returns"] == []


def test_reopened_non_receipt_and_later_real_receipt_remain_visible() -> None:
    from app.production.fba_return_reviews import fingerprint

    row = returned(
        status="IMMEDIATE_LIQUIDATION", detailed_disposition="CUSTOMER_DAMAGED"
    )
    review = {
        "version_id": 1,
        "source_row": 2,
        "source_fingerprint": fingerprint(row, "1", "2"),
        "decision": "REOPEN",
        "revision": 2,
    }
    result = report_projection([row], SCOPE, IDENTITIES, [], return_reviews=[review])
    assert result["issues"][0]["code"] == "return_status"
    assert result["returns"] == []
    review["decision"] = "NOT_RECEIVED"
    action = {
        "scope_id": "1",
        "kind": "RETURN",
        "status": "POSTED",
        "payload": {
            "lines": [
                {
                    "sku_id": "2",
                    "customer_order_ref": "ORDER1",
                    "units": "1",
                    "quality": "QUALIFIED",
                    "occurred_at": "2026-11-04T00:00:00-08:00",
                }
            ]
        },
    }
    result = report_projection(
        [row], SCOPE, IDENTITIES, [action], return_reviews=[review]
    )
    assert result["issues"][0]["code"] == "return_status"
    assert result["reviewed_returns"] == []


def test_returns_default_sellable_and_honor_explicit_damage_without_double_counting() -> (  # noqa: E501 -- Preserve the existing test identity.
    None
):
    row = returned()
    result = project([row, row])
    assert len(result["returns"]) == 1
    assert result["returns"][0]["quality"] == "QUALIFIED"
    changed = project([returned(detailed_disposition="CUSTOMER_DAMAGED")])
    assert changed["returns"][0]["quality"] == "DEFECTIVE"
    assert (
        changed["returns"][0]["source_event_ref"]
        == result["returns"][0]["source_event_ref"]
    )
    assert (
        project([returned(return_date="2026-11-04T11:00:00+00:00")])["returns"]
        == result["returns"]
    )


def test_conflicting_third_copy_cannot_reintroduce_return() -> None:
    result = project([returned(), returned(quantity=2), returned()])
    assert not result["returns"]
    assert len(result["issues"]) == 1


def test_return_requires_physical_evidence_identity_tracking_and_after_cutoff() -> None:
    changes: dict[str, Any]
    for changes in (
        {"status": "Pending"},
        {"license_plate_number": ""},
        {"asin": "WRONG"},
        {"fnsku": "WRONG"},
        {"sku": "test-sku"},
        {"detailed_disposition": "UNKNOWN"},
    ):
        result = project([returned(**changes)])
        assert not result["returns"] and result["issues"]
    assert not project([returned(return_date="2026-10-01T03:00:00-07:00")])["returns"]


def test_sales_totals_keep_report_basis_for_atomic_manual_offset() -> None:
    sale: dict[str, Any] = {
        "version_id": 3,
        "report_date": "2026-11-04",
        "source_row": 2,
        "report_type": "business_report",
        "sku": "TEST-SKU",
        "units_ordered": 20,
    }
    action: dict[str, Any] = {
        "scope_id": "1",
        "kind": "FULFILLMENT",
        "status": "POSTED",
        "occurred_at": "2026-11-04T11:00:00Z",
        "payload": {"lines": [{"sku_id": "2", "units": "6"}]},
    }
    result = project(
        [sale], [action, {**action, "scope_id": "9"}, {**action, "status": "REVERSED"}]
    )
    assert result["sales"] == [
        {
            "sku_id": "2",
            "report_units": "20",
            "business_date": "2026-11-04",
            "occurred_at": "2026-11-04T23:59:59-08:00",
            "report_version_ids": ["3"],
        }
    ]
    assert result["sales_units"] == "20"
    assert not result["returns"]


def test_prepare_reserves_later_manual_rows_and_keeps_ambiguous_rows_pending() -> None:
    row: dict[str, Any] = {
        "source_row": 2,
        "quantity": "6",
        "existing_candidates": [],
        "same_file_candidates": [],
        "bindings": [{"id": "3", "received_units": "0", "units": "10"}],
        "identity": {"tracked": True},
    }
    manual: dict[str, Any] = {
        "source_row": "3",
        "decision": "NEW",
        "allocations": [{"binding_id": "3", "units": "5"}],
    }
    batch: dict[str, Any] = {
        "id": "1",
        "resolved": [],
        "decisions": [manual],
        "rows": [row, {**row, "source_row": 3}],
        "issues": [],
    }
    assert prepare_receipt_decisions(batch) == [manual]
    batch["decisions"] = []
    result = prepare_receipt_decisions(batch)
    assert len(result) == 1 and result[0]["source_row"] == "2"
    changes: dict[str, Any]
    for changes in (
        {"quantity": "-1"},
        {"existing_candidates": [1]},
        {"same_file_candidates": [3]},
        {"bindings": []},
    ):
        assert not prepare_receipt_decisions({**batch, "rows": [{**row, **changes}]})


def test_return_reasons_preserve_raw_disposition_and_reject_conflicting_causes() -> (
    None
):
    for code in (
        "WAREHOUSE_DAMAGED",
        "CARRIER_DAMAGED",
        "DEFECTIVE",
        "CUSTOMER_DAMAGED",
    ):
        result = project([returned(detailed_disposition=code)])
        assert result["returns"][0]["reason_code"] == code
        assert result["returns"][0]["raw_disposition"] == code
    result = project([returned(detailed_disposition="EXPIRED")])
    assert result["returns"][0]["reason_code"] == "OTHER"
    assert result["returns"][0]["raw_disposition"] == "EXPIRED"
    result = project(
        [
            returned(detailed_disposition="DEFECTIVE"),
            returned(detailed_disposition="CUSTOMER_DAMAGED"),
        ]
    )
    assert not result["returns"] and result["issues"]


def test_sales_aggregate_daily_sku_and_keep_zero_for_report_corrections() -> None:
    sale: dict[str, Any] = {
        "version_id": 4,
        "report_date": "2026-11-04",
        "source_row": 2,
        "report_type": "business_report",
        "sku": "TEST-SKU",
        "units_ordered": 2,
    }
    result = project([sale, {**sale, "source_row": 3, "units_ordered": 3}])
    assert result["sales"][0]["report_units"] == "5"
    assert project([{**sale, "units_ordered": 0}])["sales"][0]["report_units"] == "0"
    invalid = project([{**sale, "units_ordered": -1}])
    assert not invalid["sales"] and invalid["issues"]


def test_sales_sync_pending_is_visible_without_preventing_withdrawal_reconciliation() -> (  # noqa: E501 -- Preserve the existing test identity.
    None
):
    sale: dict[str, Any] = {
        "version_id": 4,
        "report_date": "2026-11-04",
        "source_row": 2,
        "report_type": "business_report",
        "sku": "TEST-SKU",
        "units_ordered": 5,
    }
    action: dict[str, Any] = {
        "scope_id": "1",
        "kind": "FULFILLMENT",
        "status": "POSTED",
        "occurred_at": "2026-11-05T07:59:59Z",
        "payload": {
            "report_sales_key": "report-sales:2026-11-04:2",
            "lines": [{"sku_id": "2", "units": "5"}],
        },
    }
    assert project([sale])["sync_issues"]
    assert not project([sale], [action])["sync_issues"]
    withdrawn = project([], [action])
    assert withdrawn["sync_issues"] and not withdrawn["issues"]


def test_failed_return_update_and_withdrawal_are_visible_in_stock_status() -> None:
    row = returned()
    projection = project([row])
    assert projection["sync_issues"]
    line = projection["returns"][0]
    action: dict[str, Any] = {
        "scope_id": "1",
        "kind": "RETURN",
        "status": "POSTED",
        "occurred_at": line["occurred_at"],
        "payload": {"report_return_key": line["source_event_ref"], "lines": [line]},
    }
    assert not project([row], [action])["sync_issues"]
    assert project([returned(quantity=2)], [action])["sync_issues"]
    assert project([], [action])["sync_issues"]


def test_daily_issue_metadata_preserves_original_location_for_grouped_review() -> None:
    result = project([returned(status="Pending"), returned(sku="UNKNOWN")])
    issue = result["issues"][0]
    assert issue == {
        "code": "return_status",
        "message": "实物退回状态待核",
        "label": "2026-11-04 第2行 TEST-SKU 实物退回状态待核",
        "seller_sku": "TEST-SKU",
        "sku_id": "2",
        "report_date": "2026-11-04",
        "source_row": 2,
        "report_version_id": "1",
    }
    assert result["issues"][1]["sku_id"] is None
    assert result["issues"][1]["code"] == "unmatched_product"
    assert not result["returns"]


def test_snapshot_coverage_and_future_reports_remain_separate() -> None:
    sale = {
        "version_id": 3,
        "report_date": "2026-11-05",
        "source_row": 2,
        "report_type": "business_report",
        "sku": "TEST-SKU",
        "units_ordered": 2,
    }
    result = report_projection(
        [returned(), sale, {**sale, "report_date": "2026-11-07"}],
        SCOPE,
        IDENTITIES,
        [],
        snapshot_cutoffs={"2:QUALIFIED": "2026-11-05"},
        as_of=date(2026, 11, 6),
    )
    assert not result["sync_issues"]
    assert result["latest_report_on"] == "2026-11-05"
    assert result["sales_units"] == "2"
    damaged = report_projection(
        [returned(detailed_disposition="DEFECTIVE")],
        SCOPE,
        IDENTITIES,
        [],
        snapshot_cutoffs={"2:QUALIFIED": "2026-11-05"},
    )
    assert damaged["sync_issues"][0]["code"] == "return_pending"


def test_sync_keeps_only_shortage_sku_pending_and_preserves_previous_facts() -> None:
    sales = [
        {"sku_id": sku, "report_units": "2", "business_date": "2026-11-07"}
        for sku in ("2", "3")
    ]
    projection = {"sales": sales, "returns": [], "issues": []}
    state = {
        "identities": [
            {"scope_id": "1", "sku_id": sku, "sellable": value}
            for sku, value in (("2", "0"), ("3", "4"))
        ],
        "actions": [],
        "snapshot_cutoffs": {"1": {"2:QUALIFIED": "2026-11-05"}},
    }
    prepared = prepare_stock_sync(projection, state, SCOPE)
    assert [s["sku_id"] for s in prepared["sales"]] == ["3"]
    assert prepared["issues"][0]["sku_id"] == "2"
    assert projection["sales"] == sales
    state["actions"] = [
        {
            "scope_id": "1",
            "status": "POSTED",
            "kind": "FULFILLMENT",
            "occurred_at": "2026-11-07T23:59:59-08:00",
            "payload": {
                "report_sales_key": "report-sales:2026-11-07:2",
                "lines": [{"sku_id": "2", "units": "2"}],
            },
        }
    ]
    assert not prepare_stock_sync(projection, state, SCOPE)["issues"]


def test_sync_budget_credits_only_uncovered_returns() -> None:
    projection = project([returned()])
    projection["sales"] = [
        {"sku_id": "2", "report_units": "1", "business_date": "2026-11-07"}
    ]
    state: dict[str, Any] = {
        "identities": [{"scope_id": "1", "sku_id": "2", "sellable": "0"}],
        "actions": [],
    }
    assert not prepare_stock_sync(projection, state, SCOPE)["issues"]
    state["snapshot_cutoffs"] = {"1": {"2:QUALIFIED": "2026-11-05"}}
    assert (
        prepare_stock_sync(projection, state, SCOPE)["issues"][0]["code"]
        == "sales_stock_shortage"
    )


def test_covered_source_gaps_are_preserved_without_requesting_duplicate_stock() -> None:
    rows = [
        returned(license_plate_number="", detailed_disposition="SELLABLE"),
        returned(status="Reimbursed", detailed_disposition="SELLABLE"),
    ]
    result = report_projection(
        rows, SCOPE, IDENTITIES, [], snapshot_cutoffs={"2:QUALIFIED": "2026-11-05"}
    )
    assert not result["issues"]
    assert not result["returns"]
    assert len(result["covered_issues"]) == 2
    assert result["covered_issues"][0]["original_code"] == "return_identity"
    assert result["covered_issues"][0]["snapshot_on"] == "2026-11-05"
    assert result["covered_issues"][0]["source_row"] == 2
    # A future count, different quality or mismatched platform identity cannot
    # settle a source gap for this historical query or a different inventory.
    variations: list[dict[str, Any]] = [
        dict(as_of=date(2026, 11, 4)),
        dict(snapshot_cutoffs={"2:DEFECTIVE": "2026-11-05"}),
    ]
    for changes in variations:
        args: dict[str, Any] = {
            "snapshot_cutoffs": {"2:QUALIFIED": "2026-11-05"},
            **changes,
        }
        assert report_projection(rows, SCOPE, IDENTITIES, [], **args)["issues"]
    assert report_projection(
        [
            returned(
                asin="OTHER", license_plate_number="", detailed_disposition="SELLABLE"
            )
        ],
        SCOPE,
        IDENTITIES,
        [],
        snapshot_cutoffs={"2:QUALIFIED": "2026-11-05"},
    )["issues"]


def test_pending_sales_explain_quantity_gap_and_keep_report_locations() -> None:
    sale = {
        "version_id": 4,
        "report_date": "2026-11-07",
        "source_row": 8,
        "report_type": "business_report",
        "sku": "TEST-SKU",
        "units_ordered": 4,
    }
    state: dict[str, Any] = {
        "identities": [{**IDENTITIES[0], "sellable": "3"}],
        "actions": [],
    }
    result = prepare_stock_sync(project([sale]), state, SCOPE)
    issue = result["issues"][0]
    assert (
        issue["pending_units"],
        issue["available_units"],
        issue["shortage_units"],
    ) == ("4", "3", "1")
    assert issue["reports"] == [
        {"report_date": "2026-11-07", "version_id": "4", "source_row": 8}
    ]
    assert issue["message"] == "库存不足，销售未扣减"  # noqa: RUF001
    # Once a verified count covers that date, retry must not charge it again.
    state["snapshot_cutoffs"] = {"1": {"2:QUALIFIED": "2026-11-07"}}
    assert not prepare_stock_sync(project([sale]), state, SCOPE)["issues"]


def test_book_scope_keeps_published_sales_while_physical_return_issues_remain() -> None:
    sale = {
        "version_id": 4,
        "report_date": "2026-11-07",
        "source_row": 8,
        "report_type": "business_report",
        "sku": "TEST-SKU",
        "units_ordered": 4,
    }
    projection = project([sale, returned(status="Pending")])
    state: dict[str, Any] = {
        "identities": [{**IDENTITIES[0], "sellable": "-2"}],
        "actions": [],
    }
    strict = prepare_stock_sync(projection, state, SCOPE)
    assert not strict["sales"]
    result = prepare_stock_sync(
        projection, state, {**SCOPE, "sales_accounting_mode": "FBA_REPORT_BOOK"}
    )
    assert result["sales"] == projection["sales"]
    assert result["issues"] == projection["issues"]
    assert result["issues"] and not result["returns"]


def test_return_issue_does_not_hide_known_sales_withdrawal_but_unknown_sale_does() -> (
    None
):
    assert project([returned(status="Pending")])["sales_complete"] is True
    unknown = {
        "version_id": 4,
        "report_date": "2026-11-07",
        "source_row": 8,
        "report_type": "business_report",
        "sku": "UNKNOWN",
        "units_ordered": 1,
    }
    assert project([unknown])["sales_complete"] is False


def test_non_receipt_requires_text_evidence_before_any_database_write() -> None:
    from unittest.mock import MagicMock

    import pytest
    from app.api.errors import ApiError
    from app.production.fba_return_reviews import fingerprint, save_review

    row = returned(status="Reimbursed")
    connection = MagicMock()
    reason: Any
    for reason in (None, 0, {}, " ", "x" * 2001):
        with pytest.raises(ApiError) as rejected:
            save_review(
                connection,
                site=1,
                actor=1,
                scope="1",
                token="SIM",
                body={
                    "source_fingerprint": fingerprint(row, "1", "2"),
                    "decision": "NOT_RECEIVED",
                    "reason": reason,
                },
                row=row,
                sku="2",
                actions=[],
            )
        assert rejected.value.status_code == 422
    connection.execute.assert_not_called()
