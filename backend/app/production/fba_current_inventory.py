"""A retained platform report is a dated observation, never another stock event."""

# ruff: noqa: RUF001
import csv
from datetime import date
from io import StringIO
from typing import Any

from app.api.errors import ApiError
from app.production.fba_snapshot import parse_snapshot


def parse_current_inventory(raw: bytes, products: dict[str, Any]) -> dict[str, Any]:
    snapshot = parse_snapshot(raw, products)
    if snapshot.get("source_format") == "MANUAL_STOCKTAKE_V1":
        raise ApiError(
            422,
            "fba_inventory_report_source",
            "人工盘点整理资料用于期初核对，不能作为亚马逊原始库存报告。",
        )
    reader = csv.DictReader(StringIO(raw.decode("utf-8-sig")))
    source = {}
    for original in reader:
        source[str(reader.line_num)] = original
    fields = {
        "on_hand": ("afn-warehouse-quantity",),
        "reserved": ("reserved", "afn-reserved-quantity", "Total Reserved Quantity"),
        "unsellable": (
            "unsellable",
            "afn-unsellable-quantity",
            "unfulfillable-quantity",
        ),
    }
    for row in snapshot["rows"]:
        original = source[row["source_row"]]
        row["available"] = row.pop("units")
        for name, columns in fields.items():
            values = [
                original[column]
                for column in columns
                if column in original and original[column] != ""
            ]
            if (
                any(
                    not value.isascii() or not value.isdecimal() or len(value) > 18
                    for value in values
                )
                or len({int(value) for value in values}) > 1
            ):
                raise ApiError(
                    422,
                    "fba_inventory_report_quantity",
                    f"CSV第{row['source_row']}行：{name}数量无效或列间冲突。",
                )
            row[name] = str(int(values[0])) if values else None
    snapshot["stock_effect"] = False
    snapshot["report_kind"] = "AMAZON_FBA_INVENTORY"
    return snapshot


def validate_report_day(snapshot: dict[str, Any], today: date) -> None:
    if date.fromisoformat(snapshot["snapshot_on"]) > today:
        raise ApiError(
            422, "fba_inventory_report_future", "库存报告日期晚于店铺报告日期。"
        )
