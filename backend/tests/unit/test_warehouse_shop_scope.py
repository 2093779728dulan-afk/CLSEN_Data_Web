from __future__ import annotations

import json
from pathlib import Path
from typing import Any, cast
from unittest.mock import MagicMock

import pytest
from app.api.errors import ApiError
from app.production.identity import (
    catalog_for_report_scope,
    configured_warehouse_product_scope,
    warehouse_product_scope,
)


def test_local_binding_does_not_classify_another_site_or_warehouse(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings: Any = MagicMock(production_inventory_source_root=str(tmp_path))
    context: Any = MagicMock(site_id=1, store_id=None, report_source_scope_id=None)
    engine: Any = MagicMock()
    engine.url.database = "clsen_data_test_shop_scope"
    binding = {
        "schema": "warehouse-product-scope-v1",
        "site_id": "1",
        "database": engine.url.database,
        "warehouse_id": "23",
        "warehouse_type": "FACTORY",
        "report_source_scope_id": "7",
    }
    path = tmp_path / "warehouse-product-scope.json"
    path.write_text(json.dumps(binding), encoding="utf8")
    read = MagicMock(return_value={"sku_ids": ["29"]})
    monkeypatch.setattr("app.production.identity.warehouse_product_scope", read)
    assert (
        configured_warehouse_product_scope(
            settings, context, engine, {"id": "24", "type": "FACTORY"}
        )
        is None
    )
    context.site_id = 2
    assert (
        configured_warehouse_product_scope(
            settings, context, engine, {"id": "23", "type": "FACTORY"}
        )
        is None
    )
    read.assert_not_called()
    context.site_id = 1
    with pytest.raises(ApiError):
        configured_warehouse_product_scope(
            settings, context, engine, {"id": "23", "type": "FBA"}
        )
    assert configured_warehouse_product_scope(
        settings, context, engine, {"id": "23", "type": "FACTORY"}
    ) == {"sku_ids": ["29"]}
    read.assert_called_once_with(
        engine, context, warehouse_id="23", report_source_scope_id=7
    )


def test_unready_publication_cannot_be_treated_as_an_approved_empty_shop() -> None:
    engine: Any = MagicMock()
    rows = engine.connect.return_value.__enter__.return_value.execute.return_value
    context: Any = MagicMock(site_id=1, store_id=None, report_source_scope_id=None)
    for missing in ([], [{"current_catalog_version_id": None}]):
        rows.mappings.return_value.all.return_value = missing
        with pytest.raises(ApiError):
            warehouse_product_scope(
                engine, context, warehouse_id="23", report_source_scope_id=7
            )
    rows.mappings.return_value.all.return_value = [
        {
            "current_catalog_version_id": 8,
            "catalog_publication_revision": 12,
            "sku_id": None,
        }
    ]
    scope = warehouse_product_scope(
        engine, context, warehouse_id="23", report_source_scope_id=7
    )
    assert scope["sku_ids"] == []
    assert scope["catalog_version"] == "8:12"
    assert scope["state"] == "ready"


@pytest.mark.parametrize("store_id", [2, None])
def test_report_catalog_uses_ownership_for_selected_store_and_legacy_mapping_otherwise(
    store_id: int | None,
) -> None:
    engine: Any = MagicMock()
    connection = engine.connect.return_value.__enter__.return_value
    connection.scalar.return_value = 7
    connection.scalars.return_value = [29]
    context: Any = MagicMock(site_id=1, store_id=store_id, report_source_scope_id=7)
    catalog: Any = {
        "29": {"catalog_version": "8:12"},
        "30": {"catalog_version": "8:12"},
    }
    assert catalog_for_report_scope(engine, context, catalog, 7) == {
        "29": catalog["29"]
    }
    query, parameters = connection.scalars.call_args.args
    if store_id is not None:
        assert "product_sku_ownership" in str(query)
        assert "attribution='BOUND'" in str(query)
        assert parameters == {"site": 1, "store": 2}
    else:
        assert "product_catalog_mappings" in str(query)
        assert parameters == {"site": 1, "version": 8, "scope": 7}


def test_report_catalog_still_rejects_another_stores_report_scope() -> None:
    engine: Any = MagicMock()
    context: Any = MagicMock(site_id=1, store_id=2, report_source_scope_id=7)
    with pytest.raises(ApiError) as error:
        catalog_for_report_scope(engine, context, {}, 8)
    assert (
        cast(dict[str, str], error.value.detail)["code"] == "production_store_forbidden"
    )
    engine.connect.assert_not_called()
