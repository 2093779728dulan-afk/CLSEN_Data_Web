from types import SimpleNamespace
from typing import Any, cast

import pytest
from app.api.errors import ApiError
from app.config import Settings
from app.production.inventory_scope import default_opening_scope


def configured(identity: str = "", name: str = "") -> Settings:
    return cast(
        Settings,
        SimpleNamespace(
            production_inventory_default_owner_id=identity,
            production_inventory_default_owner_name=name,
        ),
    )


def test_no_configuration_does_not_guess_a_scope() -> None:
    assert default_opening_scope(configured()) is None


def test_explicit_default_retains_non_one_identity_and_actual_name() -> None:
    assert default_opening_scope(configured("7", "Synthetic inventory")) == {
        "owner_id": "7",
        "owner_name": "Synthetic inventory",
    }


@pytest.mark.parametrize(
    "identity,name",
    [
        ("1", ""),
        ("", "Configured name"),
        ("0", "Configured name"),
        ("01", "Configured name"),
        ("-1", "Configured name"),
        ("9223372036854775808", "Configured name"),
        ("\uff11", "Configured name"),
    ],
)
def test_invalid_or_incomplete_defaults_fail_closed(identity: str, name: str) -> None:
    with pytest.raises(ApiError) as failure:
        default_opening_scope(configured(identity, name))
    assert failure.value.status_code == 503


def test_fba_opening_injects_default_without_rewriting_legacy_scope(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from uuid import uuid4

    from app.api import production, production_fba

    request: Any = SimpleNamespace(
        app=SimpleNamespace(
            state=SimpleNamespace(settings=configured("7", "Synthetic inventory"))
        )
    )
    monkeypatch.setattr(
        production,
        "_stock_command",
        lambda _path, _request, _context, _engine, payload, _key: payload,
    )
    result = production_fba.send(
        request,
        cast(Any, None),
        cast(Any, None),
        "scopes",
        {"warehouse_id": "3"},
        uuid4(),
    )
    assert result["owner_id"] == "7"
    assert result["owner_name"] == "Synthetic inventory"
    fixed = {
        "warehouse_id": "3",
        "owner_id": "9",
        "owner_name": "Retained legacy scope",
    }
    assert (
        production_fba.send(
            request, cast(Any, None), cast(Any, None), "scopes", fixed, uuid4()
        )["owner_id"]
        == "9"
    )


def test_fba_opening_without_default_stops_before_stock_command(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from unittest.mock import Mock
    from uuid import uuid4

    from app.api import production, production_fba

    request: Any = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(settings=configured()))
    )
    write = Mock()
    monkeypatch.setattr(production, "_stock_command", write)
    with pytest.raises(ApiError) as failure:
        production_fba.send(
            request,
            cast(Any, None),
            cast(Any, None),
            "scopes",
            {"warehouse_id": "3"},
            uuid4(),
        )
    assert failure.value.status_code == 409
    write.assert_not_called()
