"""Production correction adapters preserve identity authority and operation keys."""

from types import SimpleNamespace
from typing import Any, cast
from uuid import uuid4

import pytest
from app.api import production as api
from app.api.errors import ApiError
from app.site_context import CurrentSiteContext
from fastapi import Request
from pydantic import ValidationError
from sqlalchemy.engine import Engine


def correction(**extra: Any) -> api.ProductionCorrectionInput:
    return api.ProductionCorrectionInput.model_validate(
        {
            "effective_date": "2026-12-12",
            "reason": "SIM corrected source",
            "orders": [
                {
                    "order_id": "21",
                    "expected_revision": "6",
                    "lines": [
                        {
                            "order_line_id": "301",
                            "sku_id": "1001",
                            "produced_units": "0",
                        }
                    ],
                }
            ],
            **extra,
        }
    )


def test_model_preserves_explicit_zero_and_rejects_invalid_identities() -> None:
    assert correction().orders[0].lines[0].produced_units == "0"
    with pytest.raises(ValidationError):
        api.ProductionCorrectionLine(
            order_line_id="301", sku_id="1001", produced_units="-1"
        )
    with pytest.raises(ValidationError):
        api.ProductionCorrectionLine(
            order_line_id="0", sku_id="1001", produced_units="1"
        )


def test_confirmation_uses_same_key_and_server_catalog(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}
    context, engine = cast(CurrentSiteContext, object()), cast(Engine, object())
    request = cast(
        Request,
        SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(settings=object()))),
    )
    monkeypatch.setattr(api, "require_catalog_manager", lambda c: None)
    monkeypatch.setattr(
        api, "production_skus", lambda *args: {"1001": {"sku_id": "1001"}}
    )
    monkeypatch.setattr(api, "_operation_actor", lambda *args: "SIM operator")

    def send(
        settings: Any,
        received_context: CurrentSiteContext,
        method: str,
        path: str,
        **options: Any,
    ) -> dict[str, Any]:
        captured.update(context=received_context, method=method, path=path, **options)
        return {"status": "COMPLETED"}

    monkeypatch.setattr(api, "production_request", send)
    key = uuid4()
    value = api.production_correction_confirm(
        request,
        context,
        engine,
        correction(operation_token=key, _catalog={"forged": {}}),
        key,
    )
    assert value == {"status": "COMPLETED"}
    assert captured["context"] is context
    assert captured["operation_key"] == str(key)
    assert captured["body"]["_catalog"] == {"1001": {"sku_id": "1001"}}
    assert captured["body"]["_actor_name"] == "SIM operator"
    with pytest.raises(ApiError):
        api.production_correction_confirm(
            request, context, engine, correction(operation_token=uuid4()), key
        )


def test_preview_requires_write_role_and_does_not_send_business_command(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def deny(context: CurrentSiteContext) -> None:
        raise ApiError(403, "role_forbidden", "SIM viewer")

    monkeypatch.setattr(api, "require_catalog_manager", deny)
    with pytest.raises(ApiError):
        api.production_correction_preview(
            cast(Request, object()), cast(CurrentSiteContext, object()), correction()
        )


def test_withdrawal_mode_keeps_fixed_positive_quantity_and_rejects_mixed_inputs() -> (
    None
):
    order = correction().model_dump(mode="json")["orders"][0]
    order["lines"][0].pop("produced_units")
    order["lines"][0]["withdraw_units"] = "20"
    value = correction(intent="WITHDRAW_MISREPORT", orders=[order])
    assert value.orders[0].lines[0].withdraw_units == "20"
    assert value.orders[0].lines[0].produced_units is None
    with pytest.raises(ValidationError):
        correction(orders=[order])
    for units in ["0", "-1", "1.5"]:
        order["lines"][0]["withdraw_units"] = units
        with pytest.raises(ValidationError):
            correction(intent="WITHDRAW_MISREPORT", orders=[order])
    order["lines"][0].update(withdraw_units="20", produced_units="100")
    with pytest.raises(ValidationError):
        correction(intent="WITHDRAW_MISREPORT", orders=[order])


def test_withdrawal_preview_preserves_intent_without_any_inventory_command(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}
    request = cast(
        Request,
        SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(settings=object()))),
    )
    monkeypatch.setattr(api, "require_catalog_manager", lambda c: None)

    def send(
        settings: Any,
        context: CurrentSiteContext,
        method: str,
        path: str,
        **options: Any,
    ) -> dict[str, Any]:
        captured.update(path=path, **options)
        return {"groups": []}

    monkeypatch.setattr(api, "production_request", send)
    order = correction().model_dump(mode="json")["orders"][0]
    order["lines"][0].pop("produced_units")
    order["lines"][0]["withdraw_units"] = "12"
    api.production_correction_preview(
        request,
        cast(CurrentSiteContext, object()),
        correction(intent="WITHDRAW_MISREPORT", orders=[order]),
    )
    assert captured["path"] == "order-production/corrections/preview"
    assert captured["body"]["intent"] == "WITHDRAW_MISREPORT"
    assert "produced_units" not in captured["body"]["orders"][0]["lines"][0]
