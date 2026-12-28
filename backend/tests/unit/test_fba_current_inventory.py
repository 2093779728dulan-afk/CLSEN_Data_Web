from datetime import date

import pytest
from app.api.errors import ApiError
from app.production.fba_current_inventory import (
    parse_current_inventory,
    validate_report_day,
)

PRODUCTS = {
    "identities": [
        {
            "sku_id": "11",
            "seller_sku": "SKU-A",
            "asin": "B000000001",
            "fnsku": "X000000001",
        }
    ],
    "catalog_version": "1:1",
}
BASE = "snapshot-date,sku,asin,fnsku,available,inbound-shipped"
ROW = "2026-12-10,SKU-A,B000000001,X000000001,0,17"


def test_report_keeps_zero_and_unknown_categories_without_creating_stock() -> None:
    result = parse_current_inventory((BASE + "\n" + ROW + "\n").encode(), PRODUCTS)
    row = result["rows"][0]
    assert row["available"] == "0"
    assert (
        row["on_hand"] is None and row["reserved"] is None and row["unsellable"] is None
    )
    assert row["transit_units"] == "17"
    assert result["stock_effect"] is False


def test_report_categories_must_be_explicit_and_consistent() -> None:
    result = parse_current_inventory(
        (
            BASE + ",reserved,unsellable,afn-warehouse-quantity\n" + ROW + ",3,2,5\n"
        ).encode(),
        PRODUCTS,
    )
    assert result["rows"][0]["on_hand"] == "5"
    assert result["rows"][0]["reserved"] == "3"
    with pytest.raises(ApiError):
        parse_current_inventory(
            (BASE + ",reserved,afn-reserved-quantity\n" + ROW + ",3,4\n").encode(),
            PRODUCTS,
        )
    with pytest.raises(ApiError):
        parse_current_inventory(
            (BASE + ",unsellable\n" + ROW + ",-1\n").encode(), PRODUCTS
        )


def test_report_day_cannot_claim_future_inventory() -> None:
    with pytest.raises(ApiError):
        validate_report_day({"snapshot_on": "2026-12-11"}, date(2026, 12, 10))


@pytest.mark.parametrize(
    ("reserved", "unsellable", "expected_reserved", "expected_unsellable"),
    [("8", "1", "8", "1"), ("0", "0", "0", "0"), ("", "", None, None)],
)
def test_inventory_dashboard_columns_preserve_explicit_categories(
    reserved: str,
    unsellable: str,
    expected_reserved: str | None,
    expected_unsellable: str | None,
) -> None:
    result = parse_current_inventory(
        (
            BASE + ",Total Reserved Quantity,unfulfillable-quantity,fc-transfer,"
            "Inventory Supply at FBA\n" + ROW + f",{reserved},{unsellable},21,38\n"
        ).encode(),
        PRODUCTS,
    )
    row = result["rows"][0]
    assert row["reserved"] == expected_reserved
    assert row["unsellable"] == expected_unsellable
    assert row["available"] == "0"
    assert row["transit_units"] == "17"
    assert row["on_hand"] is None
    assert result["stock_effect"] is False


@pytest.mark.parametrize(
    ("columns", "values"),
    [
        ("reserved,Total Reserved Quantity", "2,3"),
        ("unsellable,unfulfillable-quantity", "1,2"),
        ("Total Reserved Quantity", "-1"),
        ("unfulfillable-quantity", "1.5"),
    ],
)
def test_inventory_dashboard_columns_reject_conflicts_and_invalid_quantities(
    columns: str, values: str
) -> None:
    with pytest.raises(ApiError, match="数量无效或列间冲突"):
        parse_current_inventory(
            (BASE + f",{columns}\n" + ROW + f",{values}\n").encode(), PRODUCTS
        )
