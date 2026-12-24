"""Current stock export and scope/revision-bound count reimport; no posting."""

# ruff: noqa: RUF001
from __future__ import annotations

import hashlib
from io import BytesIO
from typing import Any
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile, ZipFile

from openpyxl import Workbook, load_workbook  # type: ignore[import-untyped]
from openpyxl.styles import Alignment, Font, PatternFill  # type: ignore[import-untyped]
from openpyxl.utils.exceptions import (  # type: ignore[import-untyped]
    InvalidFileException,
)

from app.api.errors import ApiError
from app.production.source_registry import validate_upload

VERSION = "clsen-stock-count-v1"
HEADERS = [
    "商品规格ID（勿改）",
    "款号",
    "颜色",
    "尺码",
    "商品规格",
    "货品状态",
    "账面数量（勿改）",
    "实盘总数",
    "库存修订（勿改）",
    "目录版本（勿改）",
]
QUALITIES = {
    "合格": "qualified_units",
    "待检": "pending_units",
    "次品": "defective_units",
    "质量未核": "unassessed_units",
}
QUALITY_CODES = {"合格": "QUALIFIED", "待检": "PENDING", "次品": "DEFECTIVE"}


def _text(value: Any) -> str:
    return "" if value is None else str(value)


def _metadata(scope: dict[str, Any]) -> dict[str, str]:
    return {
        "模板版本": VERSION,
        "站点ID": str(scope["site_id"]),
        "仓库ID": str(scope["warehouse_id"]),
        "货主ID": str(scope["owner_id"]),
    }


def inventory_count_workbook(
    scope: dict[str, Any], balances: list[dict[str, Any]], catalog: dict[str, Any]
) -> bytes:
    book = Workbook()
    summary = book.active
    summary.title = "库存汇总"
    summary.append(
        [
            "商品规格ID",
            "款号",
            "颜色",
            "尺码",
            "商品规格",
            "合格",
            "待检",
            "次品",
            "质量未核",
            "实际在库",
            "当前可发",
            "预留",
            "冻结",
        ]
    )
    count = book.create_sheet("库存盘点")
    count.append(HEADERS)
    for balance in balances:
        sku = str(balance["sku_id"])
        item = catalog.get(sku) or {
            "label": balance.get("sku_label") or f"SKU {sku}（身份待核）",
            "status": "unresolved",
            "catalog_version": "",
        }
        identity = [
            sku,
            item.get("style_code", ""),
            item.get("standard_color", ""),
            item.get("standard_size", ""),
            item["label"],
        ]
        summary.append(
            identity
            + [
                balance.get(key) if balance.get(key) is not None else "待核"
                for key in [
                    *QUALITIES.values(),
                    "on_hand_units",
                    "free_available_units",
                    "reserved_units",
                    "held_units",
                ]
            ]
        )
        for label, field in QUALITIES.items():
            current = balance.get(field)
            editable = (
                label in QUALITY_CODES
                and (scope["warehouse_type"] != "FBA" or label == "合格")
                and item.get("status") == "active"
                and current is not None
            )
            count.append(
                [
                    *identity,
                    label,
                    _text(current) if current is not None else "待核",
                    _text(current) if editable and int(str(current)) >= 0 else None,
                    str(balance["revision"]),
                    item["catalog_version"],
                ]
            )
    info = book.create_sheet("导出说明")
    for key, value in _metadata(scope).items():
        info.append([key, value])
        if key == "货主ID":
            info.row_dimensions[info.max_row].hidden = True
    info.append(["仓库", scope["warehouse_name"]])
    info.append(
        [
            "导出范围",
            "当前仓库范围的全部已建账规格，不受页面搜索和分页影响；库存汇总页仅供查看。",
        ]
    )
    info.append(
        [
            "盘点填写",
            "只修改库存盘点页的实盘总数；0有效，空白不盘点，未修改的行不调整。填写总数，不是增减量。",
        ]
    )
    info.append(
        [
            "FBA说明",
            "FBA仅盘点合格品；负账面保留，实盘须填非负总数。待检、次品和质量未核只供查看，变更沿调整可售状态及分类核对办理。",
        ]
    )
    info.append(
        [
            "版本检查",
            "规格ID、货品状态、账面数量、库存修订及目录版本勿改；库存变化后重新导出，避免旧表覆盖新收发。",
        ]
    )
    info.append(
        [
            "业务影响",
            "导出和导入预览不改变库存，核对后单独确认；旧文件重复导入不会作为新增入库。",
        ]
    )
    for sheet in book:
        sheet.freeze_panes = "F2" if sheet.title != "导出说明" else "A2"
        sheet.auto_filter.ref = (
            sheet.dimensions if sheet.title != "导出说明" else "A1:B1"
        )
        for row in sheet:
            for cell in row:
                if isinstance(cell.value, str):
                    cell.data_type = "s"
                    cell.number_format = "@"
        for cell in sheet[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="1769AA")
            cell.alignment = Alignment(vertical="center", wrap_text=True)
        sheet.row_dimensions[1].height = 32
        for cells in sheet.columns:
            sheet.column_dimensions[cells[0].column_letter].width = (
                24 if cells[0].column != 5 else 36
            )
    info.column_dimensions["A"].width = 22
    info.column_dimensions["B"].width = 100
    for number, row in enumerate(info.iter_rows(), 1):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
        info.row_dimensions[number].height = 42 if len(str(row[1].value)) > 45 else 24
    for row in count.iter_rows(min_row=2):
        if row[7].value is not None:
            row[7].fill = PatternFill("solid", fgColor="EAF3FA")
    output = BytesIO()
    book.save(output)
    book.close()
    return output.getvalue()


def preview_inventory_count(
    raw: bytes,
    filename: str,
    scope: dict[str, Any],
    balances: list[dict[str, Any]],
    catalog: dict[str, Any],
) -> dict[str, Any]:
    name = validate_upload(filename, raw)
    try:
        with ZipFile(BytesIO(raw)) as archive:
            if any(
                path.startswith("xl/externalLinks/") or path.endswith("vbaProject.bin")
                for path in archive.namelist()
            ):
                raise ApiError(
                    422, "external_workbook", "库存盘点表不能包含外部链接或宏。"
                )
        book = load_workbook(BytesIO(raw), data_only=False, keep_links=False)
    except (
        ValueError,
        OSError,
        KeyError,
        ParseError,
        BadZipFile,
        InvalidFileException,
    ) as error:
        raise ApiError(
            422, "invalid_workbook", "库存表无法读取，请重新导出当前仓库库存表。"
        ) from error
    rows: list[dict[str, Any]] = []
    issues: list[dict[str, Any]] = []
    skipped = 0
    try:
        if book.sheetnames != ["库存汇总", "库存盘点", "导出说明"]:
            raise ApiError(
                422, "invalid_header", "请导入本功能导出的库存表，保留原工作表和表头。"
            )
        sheet, info = book["库存盘点"], book["导出说明"]
        if (
            sheet.max_column != len(HEADERS)
            or sheet.max_row > 50001
            or info.max_row > 30
            or info.max_column != 2
        ):
            raise ApiError(
                422, "invalid_header", "库存表范围或模板说明已变化，请重新导出。"
            )
        metadata = {str(row[0].value): _text(row[1].value) for row in info}
        if any(metadata.get(key) != value for key, value in _metadata(scope).items()):
            raise ApiError(
                409,
                "count_scope_conflict",
                "库存表不属于当前站点或库存范围，请在对应仓库导入。",
            )
        if [c.value for c in sheet[1]] != HEADERS:
            raise ApiError(422, "invalid_header", "库存盘点表头已变化，请重新导出。")
        available = {str(b["sku_id"]): b for b in balances}
        seen: set[tuple[str, str]] = set()
        for number, cells in enumerate(sheet.iter_rows(min_row=2), 2):
            values = [c.value for c in cells]
            sku, quality = _text(values[0]), _text(values[5])
            desired = _text(values[7])
            if not desired:
                skipped += 1
                continue
            if desired == _text(values[6]):
                skipped += 1
                continue
            item, balance = catalog.get(sku), available.get(sku)
            message = None
            if (
                any(c.data_type == "f" for c in cells)
                or sheet.row_dimensions[number].hidden
                or sheet.sheet_state != "visible"
                or sheet.column_dimensions["H"].hidden
            ):
                message = "实盘行不能含公式或隐藏内容，请填写明确数量并取消隐藏。"
            elif (sku, quality) in seen:
                message = "同一商品同一状态重复，请保留一条实盘总数。"
            elif not item or not balance or item.get("status") != "active":
                message = "规格不属于当前已建账商品范围，或已停用，请勿修改规格ID。"
            elif quality not in QUALITY_CODES or (
                scope["warehouse_type"] == "FBA" and quality != "合格"
            ):
                message = "此状态仅供查看；FBA待检和不可售变更请沿调整可售状态办理。"
            elif _text(values[9]) != str(item["catalog_version"]):
                message = "商品目录已变化，请重新导出并核对商品身份。"
            elif (
                _text(values[8]) != str(balance["revision"])
                or _text(values[6]) != _text(balance.get(QUALITIES[quality]))
                or balance.get(QUALITIES[quality]) is None
            ):
                message = "库存已变化或数量待核，请重新导出，不能用旧表覆盖后续收发。"
            elif not desired.isascii() or not desired.isdecimal() or len(desired) > 18:
                message = "实盘总数须为不超过18位的非负整数；空白不盘点，0有效。"
            seen.add((sku, quality))
            if message:
                issues.append({"sheet": "库存盘点", "row": number, "message": message})
                continue
            assert item is not None and balance is not None
            current = int(str(balance[QUALITIES[quality]]))
            if int(desired) == current:
                skipped += 1
                continue
            rows.append(
                {
                    "row": number,
                    "sku_id": sku,
                    "sku_label": item["label"],
                    "quality": QUALITY_CODES[quality],
                    "quality_label": quality,
                    "units": str(int(desired)),
                    "before_units": str(current),
                    "delta_units": str(int(desired) - current),
                    "expected_balance_revision": str(balance["revision"]),
                    "purpose": "COUNT",
                }
            )
        limit = 100 if scope["warehouse_type"] == "FBA" else 500
        if len(rows) > limit:
            issues.append(
                {
                    "sheet": "库存盘点",
                    "row": 0,
                    "message": (
                        f"本批变更超过{limit}条，请分批盘点；"
                        "未填写及未改动的行不会调整。"
                    ),
                }
            )
    finally:
        book.close()
    return {
        "filename": name,
        "kind": "count",
        "warehouse_id": str(scope["warehouse_id"]),
        "owner_id": str(scope["owner_id"]),
        "warehouse_name": scope["warehouse_name"],
        "fba_scope_id": scope.get("fba_scope_id"),
        "fba_revision": scope.get("fba_revision"),
        "rows": rows,
        "issues": issues,
        "unchanged_rows": skipped,
        "source_digest": hashlib.sha256(raw).hexdigest(),
    }
