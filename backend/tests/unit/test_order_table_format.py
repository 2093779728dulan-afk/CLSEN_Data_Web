"""Latest order sheets use four explicit fields, independent of decorative columns."""

from datetime import datetime
from io import BytesIO
from typing import cast
from zipfile import ZIP_DEFLATED, ZipFile

import openpyxl  # type: ignore[import-untyped]
import pytest
from app.api.errors import ApiError
from app.production.order_tables import (
    parse_order_table,
    render_order_table,
    standard_order_workbook,
)


def test_pending_code_export_roundtrip_uses_exact_ids_without_inventing_codes() -> None:
    document = {
        "id": "19",
        "revision": "3",
        "business_date": "2026-12-29",
        "store_attribution": "UNASSIGNED",
        "lines": [
            {"sku_id": "11", "expected_units": "2"},
            {"sku_id": "12", "expected_units": "3"},
        ],
    }
    catalog = {
        "11": {"style_code": "SIM-NEW", "code": None},
        "12": {"style_code": "SIM-NEW", "code": None},
    }
    raw = render_order_table(document, catalog, site_id=1)
    parsed = parse_order_table(raw, "pending.xlsx")
    assert parsed is not None
    assert parsed["issues"] == []
    assert parsed["specification_ids"] is True
    assert [row["sku_id"] for row in parsed["rows"]] == ["11", "12"]
    assert [row["sku_code"] for row in parsed["rows"]] == ["", ""]
    assert parsed["source_units"] == "5"
    assert parsed["export_source"]["order_id"] == "19"
    assert parsed["rows"][0]["source_ref"]["cells"]["sku_id"] == "E2"
    book = openpyxl.load_workbook(BytesIO(standard_order_workbook(parsed)))
    try:
        assert book.active.title == "预计订单_v3"
        assert book.active["C2"].value == "11"
        assert book.active["C3"].value == "12"
    finally:
        book.close()


@pytest.mark.parametrize("invalid_id", ["0", "01", "=1+1", "unknown"])
def test_order_export_rejects_invalid_explicit_specification_ids(
    invalid_id: str,
) -> None:
    raw = render_order_table(
        {
            "id": "19",
            "revision": "1",
            "business_date": "2026-12-29",
            "lines": [{"sku_id": "11", "expected_units": "2"}],
        },
        {"11": {"style_code": "SIM-NEW", "code": None}},
        site_id=1,
    )
    book = openpyxl.load_workbook(BytesIO(raw))
    book.worksheets[0]["E2"] = invalid_id
    output = BytesIO()
    book.save(output)
    book.close()
    parsed = parse_order_table(output.getvalue(), "invalid.xlsx")
    assert parsed is not None and parsed["issues"]


def test_corrupted_worksheet_returns_a_localized_input_error() -> None:
    raw = source(four=True)
    stream = BytesIO()
    with (
        ZipFile(BytesIO(raw)) as original,
        ZipFile(stream, "w", ZIP_DEFLATED) as damaged,
    ):
        for name in original.namelist():
            damaged.writestr(
                name,
                b"<broken"
                if name == "xl/worksheets/sheet1.xml"
                else original.read(name),
            )
    with pytest.raises(ApiError) as error:
        parse_order_table(stream.getvalue(), "broken.xlsx")
    assert error.value.status_code == 422
    assert "读取" in cast(dict[str, str], error.value.detail)["message"]


def test_mixed_demand_round_trip_keeps_two_rows_but_one_physical_sku() -> None:
    catalog = {"1": {"style_code": "SIM", "code": "SIM-Blue-M"}}
    document = {
        "id": "7",
        "revision": "1",
        "store_attribution": "MIXED",
        "order_view": "factory",
        "business_date": "2026-12-18",
        "lines": [
            {
                "sku_id": "1",
                "expected_units": "100",
                "store_demands": [
                    {"store_id": "11", "expected_units": "60"},
                    {"store_id": "12", "expected_units": "40"},
                ],
            }
        ],
    }
    raw = render_order_table(document, catalog, site_id=1)
    result = parse_order_table(raw, "mixed.xlsx")
    assert result is not None and result["mixed_stores"] is True
    assert result["issues"] == [] and result["source_units"] == "100"
    assert result["export_source"]["order_view"] == "factory"
    assert [row["store_id"] for row in result["rows"]] == ["11", "12"]
    assert [row["source_ref"]["cells"]["store_id"] for row in result["rows"]] == [
        "E2",
        "E3",
    ]
    converted = openpyxl.load_workbook(BytesIO(standard_order_workbook(result)))
    try:
        assert converted.active.max_row == 2
        assert converted.active.cell(2, 4).value == "100"
    finally:
        converted.close()


@pytest.mark.parametrize("store", ["", "0", "=11"])
def test_mixed_demand_does_not_guess_a_blank_or_invalid_store(store: str) -> None:
    book = openpyxl.Workbook()
    book.active.append(["下单日期", "款号", "SKU", "订单数量", "店铺ID"])
    book.active.append(["2026-12-18", "SIM", "SIM-Blue-M", 2, store])
    stream = BytesIO()
    book.save(stream)
    book.close()
    result = parse_order_table(stream.getvalue(), "mixed.xlsx")
    assert result is not None and result["issues"]


def source(*, four: bool = False, second: bool = False, bad: bool = False) -> bytes:
    book = openpyxl.Workbook()
    ws = book.active
    ws.title = "11月-12月"
    if four:
        ws.append(["下单日期", "款号", "SKU", "订单数量"])
        ws.append([datetime(2026, 10, 30), "0012", "0012-sand beige-M", 7])
        ws.append([None, None, None, "=SUM(D2:D2)"])
    else:
        ws.append(
            ["下单日期", "出货日期", "品名", "款号", "颜色", "SKU", "IMAGE", "订单数量"]
        )
        ws.append(
            [
                datetime(2026, 10, 30),
                "=1/0",
                "ignored",
                "0012",
                "wrong color",
                "0012-sand beige-M",
                None,
                "=7" if bad else 7,
            ]
        )
        ws.append([None, None, None, None, None, None, None, "=SUM(H2:H2)"])
        ws.merge_cells("G2:G3")
    book.create_sheet("Sheet1").append(["旧库存测算", -999])
    if second:
        clone = book.copy_worksheet(ws)
        clone.title = "另一张订单"
    out = BytesIO()
    book.save(out)
    book.close()
    return out.getvalue()


@pytest.mark.parametrize("four", [False, True])
def test_four_fields_only_keep_exact_codes_dates_locations_and_exclude_totals(
    four: bool,
) -> None:
    result = parse_order_table(source(four=four), "original.xlsx")
    assert result is not None
    assert result["business_date"] == "2026-10-30"
    assert result["source_units"] == "7"
    assert result["excluded_rows"] == [3]
    assert result["excluded_sheets"] == ["Sheet1"]
    assert result["issues"] == []
    row = result["rows"][0]
    assert row["sku_code"] == "0012-sand beige-M"
    assert row["style_code"] == "0012"
    assert row["source_ref"]["cells"]["expected_units"] == ("D2" if four else "H2")
    assert row["color"] == row["planned_dispatch_date"] == ""


def test_quantity_formula_is_not_executed_or_trusted() -> None:
    result = parse_order_table(source(bad=True), "original.xlsx")
    assert result is not None
    assert result["source_units"] == "0"
    assert any(p["row"] == 2 and "正整数" in p["message"] for p in result["issues"])


def test_footer_before_formatted_empty_rows_and_missing_identity_are_distinct() -> None:
    book = openpyxl.load_workbook(BytesIO(source(four=True)))
    ws = book.active
    ws["A7"].number_format = "yyyy-mm-dd"
    out = BytesIO()
    book.save(out)
    result = parse_order_table(out.getvalue(), "qa.xlsx")
    assert result is not None
    assert result["excluded_rows"] == [3]
    assert result["issues"] == []
    ws["A3"] = datetime(2026, 10, 30)
    ws["D3"] = 7
    out = BytesIO()
    book.save(out)
    book.close()
    result = parse_order_table(out.getvalue(), "qa.xlsx")
    assert result is not None
    assert len(result["rows"]) == 2
    assert any(p["row"] == 3 for p in result["issues"])


def test_dated_sum_footer_and_date_only_tail_do_not_create_order_lines() -> None:
    book = openpyxl.load_workbook(BytesIO(source(four=True)))
    ws = book.active
    for row in (3, 4, 5):
        ws.cell(row, 1, datetime(2026, 9, 7))
    stream = BytesIO()
    book.save(stream)
    book.close()
    result = parse_order_table(stream.getvalue(), "synthetic-dated-footer.xlsx")
    assert result is not None
    assert result["issues"] == []
    assert [row["source_row"] for row in result["rows"]] == [2]
    assert result["excluded_rows"] == [3, 4, 5]
    assert result["business_date"] == "2026-10-30"
    assert result["source_units"] == "7"


@pytest.mark.parametrize(
    "case",
    [
        "no_footer",
        "unknown_formula",
        "numeric",
        "extra_value",
        "new_line",
        "date_formula",
        "store_only",
    ],
)
def test_date_tail_recognition_does_not_hide_incomplete_or_later_business(
    case: str,
) -> None:
    book = openpyxl.load_workbook(BytesIO(source(four=True)))
    ws = book.active
    ws["A3"] = datetime(2026, 9, 7)
    ws["A4"] = datetime(2026, 9, 7)
    if case == "no_footer":
        ws["D3"] = None
    elif case == "unknown_formula":
        ws["D3"] = "=SUM(D2:D99)"
    elif case == "numeric":
        ws["D3"] = 7
    elif case == "extra_value":
        ws["E4"] = "待确认的商品说明"
    elif case == "date_formula":
        ws["A3"] = "=TODAY()"
    elif case == "store_only":
        ws["E1"] = "店铺ID"
        ws["E2"] = "1"
        ws["E4"] = "2"
    else:
        ws["B4"] = "OTHER"
        ws["C4"] = "OTHER-M"
        ws["D4"] = 2
    stream = BytesIO()
    book.save(stream)
    book.close()
    result = parse_order_table(stream.getvalue(), "synthetic-incomplete-tail.xlsx")
    assert result is not None and result["issues"]
    assert any(row["source_row"] == 4 for row in result["rows"])


def test_two_business_sheets_are_not_silently_combined() -> None:
    with pytest.raises(ApiError) as error:
        parse_order_table(source(second=True), "original.xlsx")
    assert error.value.status_code == 422
    assert (
        cast(dict[str, object], error.value.detail)["code"] == "order_sheet_ambiguous"
    )


def test_unsafe_numeric_quantity_requires_text_without_changing_its_value() -> None:
    book = openpyxl.load_workbook(BytesIO(source(four=True)))
    ws = book.active
    ws["D2"] = 9007199254740992
    out = BytesIO()
    book.save(out)
    result = parse_order_table(out.getvalue(), "qa.xlsx")
    assert result is not None
    assert result["source_units"] == "0"
    assert any("安全精度" in p["message"] for p in result["issues"])
    ws["D2"] = "9007199254740992"
    out = BytesIO()
    book.save(out)
    book.close()
    result = parse_order_table(out.getvalue(), "qa.xlsx")
    assert result is not None
    assert result["source_units"] == "9007199254740992"
    assert not result["issues"]


def test_export_is_four_typed_fields_and_roundtrips_without_rewriting_identifiers() -> (
    None
):
    document = {
        "id": "18",
        "revision": "3",
        "business_date": "2026-10-30",
        "system_number": "QA-ORDER",
        "status": "CONFIRMED",
        "lines": [{"sku_id": "9", "expected_units": "7"}],
    }
    catalog = {"9": {"style_code": "0012", "code": "0012-sand beige-M"}}
    raw = render_order_table(document, catalog, site_id=4)
    book = openpyxl.load_workbook(BytesIO(raw))
    ws = book.worksheets[0]
    assert [c.value for c in ws[1]] == ["下单日期", "款号", "SKU", "订单数量"]
    assert ws["D2"].data_type == "n"
    assert ws["A2"].is_date
    assert ws.freeze_panes == "A2"
    book.close()
    result = parse_order_table(raw, "export.xlsx")
    assert result is not None
    assert result["source_units"] == "7"
    assert result["rows"][0]["style_code"] == "0012"
    assert result["export_source"]["order_id"] == "18"
    assert result["export_source"]["site_id"] == "4"


def test_export_retains_unknown_rows_and_never_emits_codes_as_formulas() -> None:
    doc = {
        "id": "1",
        "revision": "1",
        "business_date": "",
        "lines": [
            {"sku_id": "1", "expected_units": "7"},
            {"sku_id": "2", "expected_units": "15000000000000001"},
        ],
    }
    raw = render_order_table(
        doc, {"1": {"style_code": "=a", "code": "+SKU"}}, site_id=4
    )
    book = openpyxl.load_workbook(BytesIO(raw))
    ws = book.worksheets[0]
    assert ws.max_row == 3
    assert ws["B2"].data_type == ws["C2"].data_type == "s"
    assert ws["D3"].value == "15000000000000001"
    assert "待核" in str(book["说明"]["B8"].value)
    book.close()


def test_adjusted_production_plan_export_keeps_order_demand_and_roundtrip_source() -> (
    None
):
    document = {
        "id": "18",
        "revision": "3",
        "business_date": "2026-10-30",
        "lines": [
            {
                "sku_id": "9",
                "expected_units": "100",
                "planned_production_units": "70",
                "production_plan_reason": "use stock",
            }
        ],
    }
    raw = render_order_table(
        document, {"9": {"style_code": "QA", "code": "QA-Blue-M"}}, site_id=4
    )
    book = openpyxl.load_workbook(BytesIO(raw))
    assert book.worksheets[0]["D2"].value == 100
    assert [book["生产计划"].cell(2, c).value for c in range(1, 5)] == [
        "9",
        "100",
        "70",
        "use stock",
    ]
    book.close()
    parsed = parse_order_table(raw, "plan.xlsx")
    assert parsed is not None and parsed["source_units"] == "100"
