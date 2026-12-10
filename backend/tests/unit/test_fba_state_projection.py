from copy import deepcopy
from typing import Any, Literal
from unittest.mock import MagicMock

import pytest
from app.api import production_fba
from app.api.errors import ApiError
from app.production.fba_state_projection import project_state


def state() -> dict[str, Any]:
    return {
        "initialized": True,
        "identities": [{"scope_id": "7", "sku_id": "11"}],
        "actions": [
            {
                "id": "1",
                "scope_id": "7",
                "kind": "OBSERVATION",
                "status": "POSTED",
                "occurred_at": "2026-12-01",
                "payload": {"reason": "SIM old"},
            },
            {
                "id": "2",
                "scope_id": "7",
                "kind": "OBSERVATION",
                "status": "POSTED",
                "occurred_at": "2026-12-02",
                "payload": {"reason": "SIM current"},
            },
            {
                "id": "3",
                "scope_id": "7",
                "kind": "FULFILLMENT",
                "status": "POSTED",
                "occurred_at": "2026-12-03",
                "payload": {"lines": [{"sku_id": "11", "units": "2"}]},
            },
        ],
        "inventory_view": {
            "7": {
                "groups": [
                    {
                        "items": [
                            {
                                "sku_id": "11",
                                "received": "70",
                                "on_hand": None,
                                "available": "0",
                            }
                        ]
                    }
                ],
                "movements": [
                    {"id": str(i), "sku_id": "11", "units": "1"} for i in range(123)
                ],
                "issues": [{"id": "SIM-pending"}],
            }
        },
        "events": [{"sku_id": "11", "units": "70"}],
        "reconciliation": {"7": {"unreceived_units": "20"}},
    }


def test_overview_preserves_complete_quantities_unknowns_and_latest_observation() -> (
    None
):
    original = state()
    before = deepcopy(original)
    result = project_state(original, "overview")
    assert (
        result["inventory_view"]["7"]["groups"]
        == original["inventory_view"]["7"]["groups"]
    )
    assert result["reconciliation"] == original["reconciliation"]
    assert result["inventory_view"]["7"]["movements"] == []
    assert result["inventory_view"]["7"]["movements_deferred"] is True
    assert result["events"] == []
    assert [row["id"] for row in result["actions"]] == ["2"]
    assert original == before
    assert project_state(original, "full") is original


def test_movement_pages_keep_all_history_reachable_and_reject_another_scope() -> None:
    original = state()
    pages = [
        project_state(original, "movements", scope_id=7, sku_id=11, page=i)
        for i in range(1, 4)
    ]
    assert [len(page["items"]) for page in pages] == [50, 50, 23]
    assert all(page["total"] == 123 for page in pages)
    assert [row["id"] for page in pages for row in page["items"]] == [
        str(i) for i in range(123)
    ]
    with pytest.raises(ApiError):
        project_state(original, "movements", scope_id=8, sku_id=11)
    with pytest.raises(ApiError):
        project_state(original, "movements", scope_id=7, sku_id=12)


@pytest.mark.parametrize("projection", ["full", "overview", "movements"])
def test_state_route_keeps_requested_projection_after_daily_calculation(
    monkeypatch: pytest.MonkeyPatch,
    projection: Literal["full", "overview", "movements"],
) -> None:
    original = state()
    original["scopes"] = [{"id": "7"}]
    monkeypatch.setattr(production_fba, "read", lambda *args: deepcopy(original))
    monkeypatch.setattr(production_fba, "reconcile", lambda *args: {})
    monkeypatch.setattr(
        production_fba, "inventory_view", lambda *args: original["inventory_view"]["7"]
    )
    monkeypatch.setattr(production_fba, "load_reports", lambda *args: [])
    monkeypatch.setattr(production_fba, "report_projection", lambda *args, **kw: {})
    from app.production import fba_daily

    monkeypatch.setattr(
        fba_daily, "prepare_stock_sync", lambda *args: {"issues": [], "sync_issues": []}
    )
    result = production_fba.state(
        MagicMock(),
        MagicMock(site_id=1),
        3,
        MagicMock(),
        projection=projection,
        scope_id=7,
        sku_id=11,
        page=1,
    )
    if projection == "full":
        assert result["events"] == original["events"]
    elif projection == "overview":
        assert result["events"] == []
        assert result["inventory_view"]["7"]["movements_deferred"] is True
    else:
        assert result["total"] == 123
        assert len(result["items"]) == 50
