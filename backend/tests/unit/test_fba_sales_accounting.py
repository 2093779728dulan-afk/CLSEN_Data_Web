from types import SimpleNamespace
from typing import Any, cast
from unittest.mock import MagicMock, Mock
from uuid import uuid4

import pytest
from app.api import production, production_fba
from app.api.errors import ApiError
from fastapi import Request
from sqlalchemy.engine import Engine


def context(role: str = "data_manager") -> Any:
    return SimpleNamespace(principal_roles=frozenset([role]), site_id=1)


def test_viewer_cannot_preview_or_activate_before_any_source_read(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source = Mock()
    monkeypatch.setattr(production_fba, "sales_accounting_input", source)
    with pytest.raises(ApiError):
        production_fba.preview_sales_accounting(
            Request({"type": "http"}), context("viewer"), Mock(spec=Engine), 1
        )
    with pytest.raises(ApiError):
        production_fba.enable_sales_accounting(
            Request({"type": "http"}),
            context("viewer"),
            Mock(spec=Engine),
            {},
            1,
            uuid4(),
        )
    source.assert_not_called()


@pytest.mark.parametrize(
    "field", ["allow_negative", "_trusted_report_sales", "scope_id"]
)
def test_public_activation_rejects_client_accounting_overrides(field: str) -> None:
    key = uuid4()
    with pytest.raises(ApiError) as error:
        production_fba.enable_sales_accounting(
            Request({"type": "http"}),
            context(),
            Mock(spec=Engine),
            {"operation_token": str(key), "expected_basis": "basis", field: True},
            1,
            key,
        )
    assert cast(dict[str, Any], error.value.detail)["code"] == "invalid_command"


def test_activation_reloads_canonical_sources_under_daily_lock_and_releases_on_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connection = MagicMock()
    engine = MagicMock()
    engine.connect.return_value.__enter__.return_value = connection
    connection.scalar.return_value = 1
    source = Mock(return_value={"_trusted_report_sales": [{"sku_id": "7"}]})
    monkeypatch.setattr(production_fba, "sales_accounting_input", source)
    send = Mock(side_effect=ApiError(409, "fba_sales_preview_stale", "changed"))
    monkeypatch.setattr(production, "_stock_command", send)
    key = uuid4()
    with pytest.raises(ApiError):
        production_fba.enable_sales_accounting(
            Request({"type": "http"}),
            context(),
            engine,
            {"operation_token": str(key), "expected_basis": "basis"},
            1,
            key,
        )
    source.assert_called_once()
    assert send.call_args.args[4]["expected_basis"] == "basis"
    assert send.call_args.args[4]["_trusted_report_sales"] == [{"sku_id": "7"}]
    assert "RELEASE_LOCK" in str(connection.execute.call_args.args[0])
