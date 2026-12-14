from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any, cast
from uuid import uuid4

import pytest
from app.api import production, production_fba
from app.production import fba_transit_opening
from app.site_context import CurrentSiteContext
from fastapi import Request
from sqlalchemy.engine import Engine


def test_transit_coverage_uses_reporting_day_for_preview_and_related_views(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Clock:
        @staticmethod
        def now(zone: Any) -> datetime:
            return datetime(2026, 12, 11, 3, tzinfo=UTC).astimezone(zone)

    scope = {"id": "2", "report_source_scope_id": "1", "transit_coverage": []}
    opening = {
        "digest": "a",
        "snapshot_on": "2026-11-04",
        "rows": [
            {
                "sku_id": "10",
                "source_row": "2",
                "units": "10",
                "snapshot_on": "2026-11-04",
            }
        ],
        "settlements": [
            {
                "event_id": "coverage:1",
                "source_id": "a",
                "sku_id": "10",
                "source_row": "2",
                "units": "6",
                "business_date": "2026-12-10",
            }
        ],
    }
    monkeypatch.setattr(production_fba, "datetime", Clock)
    monkeypatch.setattr(production_fba, "read", lambda *args: scope)
    monkeypatch.setattr(production_fba, "production_skus", lambda *args: {})
    monkeypatch.setattr(production_fba, "catalog_for_report_scope", lambda *args: {})
    monkeypatch.setattr(
        fba_transit_opening, "load_transit_opening", lambda *args: opening
    )
    request: Any = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(settings=object()))
    )
    context: Any = SimpleNamespace(reporting_timezone="America/Los_Angeles")
    result = production_fba.transit_opening(request, context, cast(Engine, object()), 2)
    assert result["business_today"] == "2026-12-10"
    assert result["rows"][0]["remaining_units"] == "4"


@pytest.mark.parametrize("command", ["transit-settle", "transit-reverse"])
def test_transit_commands_reverify_source_and_do_not_set_up_or_post_stock(
    monkeypatch: pytest.MonkeyPatch,
    command: str,
) -> None:
    sent: list[Any] = []
    monkeypatch.setattr(
        production_fba, "transit_opening", lambda *args: {"source_id": "verified"}
    )

    def stock_command(*args: Any) -> dict[str, str]:
        sent.append(args)
        return {"inventory_delta": "0"}

    monkeypatch.setattr(production, "_stock_command", stock_command)
    monkeypatch.setattr(
        production_fba,
        "receipt_product_setup",
        lambda *args: pytest.fail("must not set up stock"),
    )
    result = production_fba.send(
        cast(Request, object()),
        cast(CurrentSiteContext, object()),
        cast(Engine, object()),
        command,
        {"scope_id": "2", "_verified_historical_source": "forged"},
        uuid4(),
    )
    assert result == {"inventory_delta": "0"}
    assert sent[0][0] == "fba-" + command
    assert sent[0][-2]["_verified_historical_source"] == "verified"
