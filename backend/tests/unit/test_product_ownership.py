"""Product ownership distinguishes unknown, independent goods and store access."""

from dataclasses import replace
from typing import cast
from unittest.mock import MagicMock

import pytest
from app.api.errors import ApiError
from app.catalog.inventory import CatalogIdentityInventory
from app.catalog.ownership import (
    ProductOwnershipService,
    require_sku_ownership,
    scope_catalog_items,
    validate_source_ownership,
)
from app.catalog.production_sources import (
    ProductionSource,
    ProductionSourceRow,
    validate_source_scope,
)
from app.site_context import CurrentSiteContext


def context() -> CurrentSiteContext:
    return CurrentSiteContext(
        1,
        frozenset({"admin"}),
        1,
        "SIM",
        "Synthetic",
        1,
        1,
        "UTC",
        "UTC",
        "USD",
        store_id=1,
    )


@pytest.mark.parametrize(
    "row,unassigned,code",
    [
        (None, True, "product_ownership_pending"),
        (
            {"attribution": "UNASSIGNED", "store_id": None},
            False,
            "product_store_forbidden",
        ),
        ({"attribution": "BOUND", "store_id": 2}, False, "product_store_forbidden"),
        ({"attribution": "BOUND", "store_id": 1}, True, "product_store_forbidden"),
    ],
)
def test_unknown_and_different_owners_are_not_relabelled(
    row: dict[str, object] | None, unassigned: bool, code: str
) -> None:
    connection = MagicMock()
    connection.execute.return_value.mappings.return_value.one_or_none.return_value = row
    with pytest.raises(ApiError) as error:
        require_sku_ownership(connection, 1, 11, 1, unassigned=unassigned)
    assert cast(dict[str, str], error.value.detail)["code"] == code


def test_catalog_selection_keeps_explicit_independent_goods_but_not_unknown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.catalog import ownership

    monkeypatch.setattr(
        ownership,
        "ownership_rows",
        lambda *args, **kwargs: {
            1: {
                "store_id": 1,
                "attribution": "BOUND",
                "revision": 1,
                "store_name": "广州",
            },
            2: {
                "store_id": 2,
                "attribution": "BOUND",
                "revision": 1,
                "store_name": "武汉",
            },
            3: {
                "store_id": None,
                "attribution": "UNASSIGNED",
                "revision": 1,
                "store_name": None,
            },
        },
    )
    catalog = {str(i): {"sku_id": str(i), "style_id": str(i + 10)} for i in range(1, 5)}
    connection = MagicMock()
    connection.scalars.return_value = [1, 2]
    assert set(scope_catalog_items(connection, context(), catalog)) == {"1", "3"}
    assert set(
        scope_catalog_items(connection, context(), catalog, all_accessible=True)
    ) == {"1", "2", "3"}


def test_source_normalization_does_not_bypass_existing_style_ownership(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.catalog import ownership

    guard = MagicMock(
        side_effect=ApiError(403, "product_store_forbidden", "wrong store")
    )
    monkeypatch.setattr(ownership, "require_sku_ownership", guard)
    inventory = CatalogIdentityInventory(
        ({"style_id": 11, "style_code": "9701"},),
        ({"sku_id": 22, "style_id": 11, "internal_display_sku": "9701-Blue-M"},),
    )
    source = ProductionSource(
        source_name="SIM",
        rows=[
            ProductionSourceRow(
                style_code=" 9701 ", color="Blue", size="M", formal_sku="9701-Blue-M"
            )
        ],
    )
    with pytest.raises(ApiError):
        validate_source_ownership(MagicMock(), 1, inventory, source, 2)
    assert guard.call_args.args[2:4] == (22, 2)


def test_unassigned_products_cannot_request_platform_membership() -> None:
    connection = MagicMock()
    source = ProductionSource(
        source_name="SIM",
        product_attribution="unassigned",
        report_source_scope_id=1,
        rows=[ProductionSourceRow(style_code="9701", color="Blue", size="M")],
    )
    with pytest.raises(ApiError) as error:
        validate_source_scope(connection, 1, source)
    assert (
        cast(dict[str, str], error.value.detail)["code"] == "unassigned_channel_invalid"
    )
    connection.execute.assert_not_called()


@pytest.mark.parametrize(
    "subject,target",
    [(replace(context(), principal_roles=frozenset({"viewer"})), 1), (context(), 2)],
)
def test_uniform_roles_do_not_authorize_another_store_target(
    subject: CurrentSiteContext, target: int
) -> None:
    from uuid import uuid4

    engine = MagicMock()
    with pytest.raises(ApiError):
        ProductOwnershipService(engine).confirm(
            subject, 11, target, 0, 1, "SIM confirmed source", uuid4()
        )
    engine.begin.assert_not_called()
