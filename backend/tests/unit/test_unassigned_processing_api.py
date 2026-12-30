from typing import Any, cast
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from app.api import production
from app.api.errors import ApiError
from app.site_context import CurrentSiteContext
from fastapi import Request


def context(role: str = "admin") -> CurrentSiteContext:
    return CurrentSiteContext(
        principal_user_id=1,
        principal_roles=frozenset({role}),
        site_id=1,
        site_code="DEMO_LOCAL_ONLY",
        site_display_name="Synthetic",
        site_config_version_id=1,
        site_config_revision=1,
        source_timezone="UTC",
        reporting_timezone="UTC",
        currency_code="USD",
        store_id=1,
    )


def test_first_assignment_preview_uses_normal_read_proxy(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    proxy = MagicMock(return_value={"inventory_delta": "0"})
    monkeypatch.setattr(production, "production_request", proxy)
    request = cast(Request, MagicMock())
    result = production.order_store_assignment_preview(10, request, context())
    assert result == {"inventory_delta": "0"}
    assert proxy.call_args.args[2:] == ("GET", "orders/10/store-assignment")


def test_viewer_cannot_request_first_assignment_preview() -> None:
    with pytest.raises(ApiError) as failure:
        production.order_store_assignment_preview(
            10, cast(Request, MagicMock()), context("viewer")
        )
    assert cast(dict[str, str], failure.value.detail)["code"] == "role_forbidden"


def test_first_assignment_replaces_client_identity_metadata(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    token = uuid4()
    catalog = {"1001": {"sku_id": "1001"}}
    monkeypatch.setattr(production, "production_skus", lambda *_: catalog)
    monkeypatch.setattr(production, "_operation_actor", lambda *_: "Synthetic")
    proxy = MagicMock(return_value={"id": "10"})
    monkeypatch.setattr(production, "production_request", proxy)
    body: dict[str, Any] = {
        "operation_token": str(token),
        "expected_revision": "2",
        "preview_hash": "a" * 64,
        "reason": "Synthetic confirmed ownership",
        "_catalog": {"forged": True},
    }
    production.send_command(
        "orders",
        10,
        "assign-store",
        "POST",
        cast(Request, MagicMock()),
        context(),
        MagicMock(),
        body,
        token,
    )
    assert proxy.call_args.args[3] == "orders/10/assign-store"
    assert proxy.call_args.kwargs["body"]["_catalog"] == catalog
    assert proxy.call_args.kwargs["operation_key"] == str(token)
