from typing import cast
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from app.api.errors import ApiError
from app.api.production import _directory_payload
from app.site_context import CurrentSiteContext


def test_standard_codes_resolve_only_the_explicit_seller_scope() -> None:
    from dataclasses import replace

    from app.production.identity import resolve_standard_codes

    engine = MagicMock()
    connection = engine.connect.return_value.__enter__.return_value
    connection.scalars.return_value = [9]
    connection.execute.return_value.mappings.return_value.all.return_value = [
        {"seller_sku_match_bytes": b"External-A", "sku_id": 3}
    ]
    catalog: dict[str, dict[str, str | None]] = {
        "3": {"catalog_version": "17:1", "code": "Internal-A", "status": "active"}
    }
    selected = replace(context(), store_id=2, report_source_scope_id=9)
    assert resolve_standard_codes(engine, selected, catalog, ["External-A"]) == {
        "External-A": catalog["3"]
    }
    assert connection.scalars.call_args.args[1]["scope"] == 9
    assert connection.execute.call_args.args[1]["scope"] == 9
    connection.scalars.return_value = [9, 10]
    with pytest.raises(ApiError) as error:
        resolve_standard_codes(engine, context(), catalog, ["External-A"])
    assert cast(dict[str, str], error.value.detail)["code"] == "source_scope_ambiguous"


def context(role: str = "data_manager") -> CurrentSiteContext:
    return CurrentSiteContext(
        principal_user_id=7,
        principal_roles=frozenset({role}),
        site_id=1,
        site_code="qa",
        site_display_name="QA",
        site_config_version_id=1,
        site_config_revision=1,
        source_timezone="UTC",
        reporting_timezone="UTC",
        currency_code="USD",
    )


def test_directory_scope_selection_is_validated_in_current_site() -> None:
    engine = MagicMock()
    connection = engine.connect.return_value.__enter__.return_value
    connection.execute.return_value.scalar.return_value = 9
    key = uuid4()
    result = _directory_payload(
        {
            "operation_token": str(key),
            "seller_account": "scope:9",
            "marketplace": "US",
            "name": "FBA QA",
        },
        key,
        context(),
        engine,
    )
    assert result["seller_account"] == "scope:9"
    assert any(
        call.args[1] == {"site": 1, "id": "9"}
        for call in connection.execute.call_args_list
    )
    connection.execute.return_value.scalar.return_value = None
    with pytest.raises(ApiError):
        _directory_payload(
            {
                "operation_token": str(key),
                "seller_account": "scope:9",
                "marketplace": "US",
            },
            key,
            context(),
            engine,
        )


def test_directory_scope_cannot_be_written_by_viewer_or_wrong_market() -> None:
    key = uuid4()
    engine = MagicMock()
    with pytest.raises(ApiError):
        _directory_payload(
            {
                "operation_token": str(key),
                "seller_account": "scope:9",
                "marketplace": "US",
            },
            key,
            context("viewer"),
            engine,
        )
    with pytest.raises(ApiError):
        _directory_payload(
            {
                "operation_token": str(key),
                "seller_account": "scope:9",
                "marketplace": "JP",
            },
            key,
            context(),
            engine,
        )


def test_warehouse_store_eligibility_reaches_java_without_dropping_selection() -> None:
    from unittest.mock import MagicMock
    from uuid import uuid4

    token = uuid4()
    ctx = context()
    result = _directory_payload(
        {"operation_token": str(token), "store_use_mode": "SELECTED", "store_ids": []},
        token,
        ctx,
        MagicMock(),
    )
    assert result["store_use_mode"] == "SELECTED"
    assert result["store_ids"] == []


def test_standard_code_normalization_is_linear_and_ambiguities_still_reject(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from dataclasses import replace
    from unittest.mock import Mock

    from app.catalog import normalization
    from app.production.identity import resolve_standard_codes

    engine = MagicMock()
    connection = engine.connect.return_value.__enter__.return_value
    connection.scalars.return_value = [9]
    connection.execute.return_value.mappings.return_value.all.return_value = []
    catalog: dict[str, dict[str, str | None]] = {
        str(i): {"catalog_version": "17:1", "code": f"CODE-{i}", "status": "active"}
        for i in range(500)
    }
    counter = Mock(wraps=normalization.seller_sku_match_v1)
    monkeypatch.setattr(normalization, "seller_sku_match_v1", counter)
    selected = replace(context(), store_id=2, report_source_scope_id=9)
    assert (
        len(
            resolve_standard_codes(
                engine, selected, catalog, [f"CODE-{i}" for i in range(500)]
            )
        )
        == 500
    )
    assert counter.call_count == 1000
    connection.execute.return_value.mappings.return_value.all.return_value = [
        {"seller_sku_match_bytes": b"CODE-1", "sku_id": 2}
    ]
    assert resolve_standard_codes(engine, selected, catalog, ["CODE-1"]) == {}
