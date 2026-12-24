import asyncio
from copy import deepcopy
from io import BytesIO
from types import SimpleNamespace
from typing import Any

import pytest
from app.api.errors import ApiError
from app.production.inventory_count_exchange import (
    inventory_count_workbook,
    preview_inventory_count,
)
from openpyxl import load_workbook  # type: ignore[import-untyped]

CountSource = tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any]]


@pytest.fixture
def source() -> CountSource:
    scope = {
        "site_id": "1",
        "warehouse_id": "10",
        "owner_id": "1",
        "warehouse_type": "OWN",
        "warehouse_name": "虚构盘点仓",
    }
    catalog = {
        "11": {
            "label": "SIM-Black-S",
            "style_code": "SIM",
            "standard_color": "Black",
            "standard_size": "S",
            "status": "active",
            "catalog_version": "1:2",
        }
    }
    balances = [
        {
            "sku_id": "11",
            "revision": "2",
            "qualified_units": "8",
            "pending_units": "2",
            "defective_units": "1",
            "unassessed_units": "0",
            "on_hand_units": "11",
            "free_available_units": "7",
            "reserved_units": "1",
            "held_units": "0",
        }
    ]
    return scope, balances, catalog


def modify(raw: bytes, edits: dict[str, Any], sheet: str = "库存盘点") -> bytes:
    book = load_workbook(BytesIO(raw))
    for cell, value in edits.items():
        book[sheet][cell] = value
    result = BytesIO()
    book.save(result)
    book.close()
    return result.getvalue()


def preview(raw: bytes, source: CountSource) -> dict[str, Any]:
    return preview_inventory_count(raw, "SIM-stock.xlsx", *source)


def test_export_roundtrip_does_not_add_stock_and_keeps_all_qualities(
    source: CountSource,
) -> None:
    raw = inventory_count_workbook(*source)
    result = preview(raw, source)
    assert result["rows"] == [] and result["issues"] == []
    book = load_workbook(BytesIO(raw))
    assert book["库存汇总"].max_row == 2
    assert book["库存盘点"].max_row == 5
    assert book["库存盘点"]["H2"].value == "8"
    assert book["库存盘点"]["H5"].value is None
    info = book["导出说明"]
    owner_row = next(row[0].row for row in info if row[0].value == "货主ID")
    assert info.row_dimensions[owner_row].hidden
    # Old visible metadata remains readable and must retain its scope checks.
    info.row_dimensions[owner_row].hidden = False
    legacy = BytesIO()
    book.save(legacy)
    book.close()
    assert preview(legacy.getvalue(), source)["issues"] == []
    other = deepcopy(source)
    other[0]["owner_id"] = "999"
    with pytest.raises(ApiError):
        preview(legacy.getvalue(), other)


@pytest.mark.parametrize(
    "quality,row", [("QUALIFIED", 2), ("PENDING", 3), ("DEFECTIVE", 4)]
)
def test_zero_is_an_absolute_count_in_each_domestic_quality(
    source: CountSource, quality: str, row: int
) -> None:
    raw = modify(inventory_count_workbook(*source), {f"H{row}": 0})
    result = preview(raw, source)
    assert result["issues"] == []
    assert result["rows"][0]["units"] == "0"
    assert result["rows"][0]["quality"] == quality
    assert result["rows"][0]["expected_balance_revision"] == "2"
    assert int(result["rows"][0]["delta_units"]) < 0


def test_blank_is_not_zero(source: CountSource) -> None:
    raw = modify(inventory_count_workbook(*source), {"H2": None})
    assert preview(raw, source)["rows"] == []


@pytest.mark.parametrize("value", [-1, 1.5, "=8+1", True, "1" * 19])
def test_invalid_count_has_a_chinese_source_row_and_cannot_post(
    source: CountSource, value: Any
) -> None:
    raw = modify(inventory_count_workbook(*source), {"H2": value})
    result = preview(raw, source)
    assert result["rows"] == []
    assert result["issues"][0]["row"] == 2
    assert result["issues"][0]["sheet"] == "库存盘点"


@pytest.mark.parametrize("field", ["site_id", "warehouse_id", "owner_id"])
def test_cross_scope_reimport_is_rejected(source: CountSource, field: str) -> None:
    raw = inventory_count_workbook(*source)
    other = deepcopy(source)
    other[0][field] = "999"
    with pytest.raises(ApiError):
        preview(raw, other)


def test_repeated_posted_file_is_stale_instead_of_a_second_receipt(
    source: CountSource,
) -> None:
    raw = modify(inventory_count_workbook(*source), {"H2": "9"})
    result = preview(raw, source)
    assert result["rows"][0]["delta_units"] == "1"
    updated = deepcopy(source)
    updated[1][0].update(revision="3", qualified_units="9")
    repeated = preview(raw, updated)
    assert repeated["rows"] == []
    assert "库存已变化" in repeated["issues"][0]["message"]


def test_catalog_revision_and_unknown_baseline_are_not_guessed(
    source: CountSource,
) -> None:
    raw = modify(inventory_count_workbook(*source), {"H2": "9"})
    changed = deepcopy(source)
    changed[2]["11"]["catalog_version"] = "1:3"
    assert "商品目录" in preview(raw, changed)["issues"][0]["message"]
    changed = deepcopy(source)
    changed[1][0]["qualified_units"] = None
    assert "数量待核" in preview(raw, changed)["issues"][0]["message"]


def test_fba_exports_other_qualities_read_only_and_keeps_the_existing_writer(
    source: CountSource,
) -> None:
    source[0].update(warehouse_type="FBA", fba_scope_id="7", fba_revision="4")
    raw = inventory_count_workbook(*source)
    book = load_workbook(BytesIO(raw))
    assert book["库存盘点"]["H3"].value is None
    assert book["库存盘点"]["G3"].value == "2"
    book.close()
    result = preview(modify(raw, {"H2": "9"}), source)
    assert result["fba_scope_id"] == "7" and result["fba_revision"] == "4"
    assert result["rows"][0]["delta_units"] == "1"
    blocked = preview(modify(raw, {"H3": "1"}), source)
    assert blocked["rows"] == [] and "调整可售状态" in blocked["issues"][0]["message"]


def test_server_scope_context_filters_warehouse_owner_and_fba_catalog(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.api import production as api

    def read(
        _settings: Any, _context: Any, _method: str, path: str, **_kwargs: Any
    ) -> dict[str, Any]:
        if path == "inventory/availability":
            return {
                "scopes": [
                    {
                        "warehouse_id": "2",
                        "owner_id": "1",
                        "warehouse_status": "ACTIVE",
                        "warehouse_type": "FBA",
                        "warehouse_name": "SIM",
                    }
                ],
                "items": [
                    {"warehouse_id": "2", "owner_id": "1", "sku_id": "11"},
                    {"warehouse_id": "3", "owner_id": "1", "sku_id": "99"},
                ],
            }
        return {
            "scopes": [
                {
                    "id": "7",
                    "owner_id": "1",
                    "revision": "4",
                    "report_source_scope_id": "3",
                }
            ],
            "identities": [
                {"sku_id": "11", "scope_id": "7"},
                {"sku_id": "12", "scope_id": "8"},
            ],
        }

    monkeypatch.setattr(api, "production_request", read)
    monkeypatch.setattr(api, "production_skus", lambda *_: {"11": {}, "12": {}})
    monkeypatch.setattr(
        api, "catalog_for_report_scope", lambda *_: {"11": {}, "12": {}}
    )
    request: Any = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(settings=None))
    )
    context: Any = SimpleNamespace(site_id=1)
    engine: Any = None
    scope, balances, catalog = api._count_exchange_context(
        request, context, engine, 2, 1
    )
    assert scope["fba_scope_id"] == "7"
    assert list(catalog) == ["11"] and len(balances) == 1
    with pytest.raises(ApiError):
        api._count_exchange_context(request, context, engine, 2, 9)


def test_duplicate_changed_rows_block_the_whole_preview(source: CountSource) -> None:
    raw = modify(inventory_count_workbook(*source), {"H2": "9"})
    book = load_workbook(BytesIO(raw))
    sheet = book["库存盘点"]
    sheet.append([cell.value for cell in sheet[2]])
    output = BytesIO()
    book.save(output)
    book.close()
    result = preview(output.getvalue(), source)
    assert len(result["rows"]) == 1
    assert "重复" in result["issues"][0]["message"]


def test_viewer_cannot_upload_a_count_preview() -> None:
    from app.api.production import count_exchange_preview

    request: Any = None
    context: Any = SimpleNamespace(principal_roles=frozenset({"viewer"}))
    engine: Any = None
    with pytest.raises(ApiError) as caught:
        asyncio.run(count_exchange_preview(request, context, engine, 1, 1))
    assert caught.value.status_code == 403


def test_export_keeps_unmatched_balances_visible_without_inventing_identity(
    source: CountSource,
) -> None:
    source[1].append({**source[1][0], "sku_id": "999"})
    book = load_workbook(BytesIO(inventory_count_workbook(*source)))
    assert book["库存汇总"].max_row == 3
    assert "身份待核" in book["库存汇总"]["E3"].value
    assert book["库存盘点"]["H6"].value is None
    book.close()


def test_negative_book_exports_signed_but_requires_explicit_nonnegative_count(
    source: CountSource,
) -> None:
    scope, balances, catalog = source
    scope["warehouse_type"] = "FBA"
    balances[0].update(
        qualified_units="-3", on_hand_units="-3", free_available_units="0"
    )
    raw = inventory_count_workbook(scope, balances, catalog)
    book = load_workbook(BytesIO(raw))
    assert book["库存盘点"]["G2"].value == "-3"
    assert book["库存盘点"]["H2"].value is None
    book.close()
    assert preview(raw, source)["rows"] == []
    zero = preview(modify(raw, {"H2": "0"}), source)
    assert not zero["issues"] and zero["rows"][0]["delta_units"] == "3"
    invalid = preview(modify(raw, {"H2": "-1"}), source)
    assert invalid["issues"] and not invalid["rows"]
