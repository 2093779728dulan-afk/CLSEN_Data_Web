"""V2 manual evidence and portable review workbook; no inventory writes."""

# ruff: noqa: RUF001 -- Chinese user-facing punctuation.
import csv
import hashlib
import json
import re
from datetime import date, datetime
from io import BytesIO, StringIO
from typing import Any
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile, ZipFile
from zoneinfo import ZoneInfo

import openpyxl  # type: ignore[import-untyped]
from openpyxl.utils.exceptions import (  # type: ignore[import-untyped]
    InvalidFileException,
)

from app.api.errors import ApiError

CONTRACT = "fba_receiving_v2"
MANUAL_HEADERS = (
    "模板版本",
    "接收行ID",
    "商品规格ID",
    "接收日期",
    "实收数量",
    "实收质量",
    "FBA货件号",
    "原收货单及行引用",
    "发生时间",
)


def manual_template() -> bytes:
    output = StringIO(newline="")
    csv.writer(output).writerow(MANUAL_HEADERS)
    return output.getvalue().encode("utf-8-sig")


def is_manual_template(raw: bytes) -> bool:
    try:
        return (
            tuple(next(csv.reader(StringIO(raw.decode("utf-8-sig"))))) == MANUAL_HEADERS
        )
    except UnicodeError, csv.Error, StopIteration:
        return False


def parse_manual_template(raw: bytes) -> dict[str, Any]:
    try:
        reader = csv.DictReader(
            StringIO(raw.decode("utf-8-sig"), newline=""), strict=True
        )
        if tuple(reader.fieldnames or ()) != MANUAL_HEADERS:
            raise ValueError("headers")
        lines = []
        for number, row in enumerate(reader, 2):
            if (
                None in row
                or None in row.values()
                or row["模板版本"] != CONTRACT
                or not row["原收货单及行引用"]
            ):
                raise ValueError(f"第{number}行：请保留模板版本、原列及收货单行依据")
            lines.append(
                {
                    "line_id": row["接收行ID"],
                    "sku_id": row["商品规格ID"],
                    "business_date": row["接收日期"],
                    "quantity": row["实收数量"],
                    "quality": row["实收质量"],
                    "reference_number": row["FBA货件号"],
                    "source_document": row["原收货单及行引用"],
                    "occurred_at": row["发生时间"],
                }
            )
        payload = {"contract_version": CONTRACT, "lines": lines}
        manual_rows(payload)
        return payload
    except (UnicodeError, csv.Error, ValueError) as exc:
        raise ApiError(
            422, "fba_manual_template_invalid", f"手工收货模板无效：{exc}"
        ) from exc


def is_receiving_batch(batch: dict[str, Any]) -> bool:
    return (
        bool(batch.get("receipt_analysis"))
        or batch.get("receipt_contract") == CONTRACT
        or (batch.get("draft_payload") or {}).get("contract_version") == CONTRACT
        or any("segments" in d for d in batch.get("decisions", []))
    )


def original_row(row: dict[str, Any]) -> str:
    return json.dumps(
        {
            k: row[k]
            for k in (
                "source_row",
                "raw",
                "fingerprint",
                "quantity",
                "occurred_at",
                "business_date",
                "sku_id",
                "quality",
            )
            if k in row
        },
        ensure_ascii=False,
        sort_keys=True,
    )


def manual_rows(payload: dict[str, Any]) -> dict[str, Any]:
    lines = payload.get("lines")
    if not isinstance(lines, list) or not 1 <= len(lines) <= 1000:
        raise ApiError(422, "fba_manual_invalid", "请填写1至1000行收货商品。")
    rows = []
    seen = set()
    try:
        for line in lines:
            key = str(line["line_id"])
            sku = str(line["sku_id"])
            quantity = str(line["quantity"])
            if (
                not re.fullmatch(r"[1-9][0-9]{0,8}", key)
                or key in seen
                or not re.fullmatch(r"[1-9][0-9]{0,18}", sku)
                or not re.fullmatch(r"-?[1-9][0-9]{0,8}", quantity)
            ):
                raise ValueError("identity or quantity")
            seen.add(key)
            day = str(line.get("business_date", payload.get("business_date", "")))
            date.fromisoformat(day)
            quality = str(line["quality"])
            disposition = {
                "QUALIFIED": "SELLABLE",
                "PENDING": "PENDING",
                "DEFECTIVE": "DEFECTIVE",
            }[quality]
            occurred = str(line.get("occurred_at", ""))
            if occurred:
                stamp = datetime.fromisoformat(occurred)
                if (
                    stamp.utcoffset() is None
                    or stamp.astimezone(ZoneInfo("America/Los_Angeles")).utcoffset()
                    != stamp.utcoffset()
                    or stamp.date().isoformat() != day
                ):
                    raise ValueError("time")
            reference = str(line.get("reference_number", ""))
            if len(reference) > 255:
                raise ValueError("reference")
            raw = {
                "Reference ID": reference,
                "Disposition": disposition,
                "Event Type": "Receipts",
                "Country": "US",
                "Store": "",
                "Date and Time": occurred,
                "Fulfillment Center": "",
                "MSKU": "",
                "FNSKU": "",
                "ASIN": "",
            }
            rows.append(
                {
                    "source_row": int(key),
                    "sku_id": sku,
                    "quantity": quantity,
                    "business_date": day,
                    "occurred_at": occurred,
                    "quality": quality,
                    "raw": raw,
                    "same_file_candidates": [],
                    "fingerprint": hashlib.sha256(
                        json.dumps(
                            [
                                sku,
                                day,
                                occurred,
                                reference,
                                quality,
                                quantity,
                                str(line.get("source_document", "")),
                            ],
                            ensure_ascii=False,
                            separators=(",", ":"),
                        ).encode()
                    ).hexdigest(),
                }
            )
    except (KeyError, TypeError, ValueError) as exc:
        raise ApiError(
            422, "fba_manual_invalid", "请核对稳定商品ID、实际日期、质量及非零数量。"
        ) from exc
    return {"rows": rows, "issues": []}


def export_receiving(batch: dict[str, Any]) -> bytes:
    book = openpyxl.Workbook()
    info = book.active
    info.title = "生成信息"
    for pair in [
        ("模板版本", CONTRACT),
        ("批次ID", str(batch["id"])),
        ("范围ID", str(batch["scope_id"])),
        ("修订", str(batch["revision"])),
        ("原件SHA256", batch["digest"]),
    ]:
        info.append(pair)
    source = book.create_sheet("原始资料")
    source.append(("原行ID", "原始资料JSON"))
    decisions = book.create_sheet("数量段决定")
    decisions.append(("原行ID", "数量段JSON"))
    for row in batch["rows"]:
        row_id = str(row["source_row"])
        source.append((row_id, original_row(row)))
        decision: dict[str, Any] = next(
            (d for d in batch["decisions"] if str(d["source_row"]) == row_id), {}
        )
        decisions.append(
            (row_id, json.dumps(decision.get("segments", []), ensure_ascii=False))
        )
    for sheet in book:
        sheet.freeze_panes = "A2"
        for row in sheet:
            for cell in row:
                cell.data_type = "s"
                cell.number_format = "@"
    output = BytesIO()
    book.save(output)
    book.close()
    return output.getvalue()


def parse_receiving(raw: bytes, batch: dict[str, Any]) -> dict[str, Any]:
    try:
        if not raw or len(raw) > 2_000_000:
            raise ValueError("size")
        with ZipFile(BytesIO(raw)) as archive:
            if (
                len(archive.infolist()) > 1000
                or sum(x.file_size for x in archive.infolist()) > 20_000_000
            ):
                raise ValueError("envelope")
        book = openpyxl.load_workbook(BytesIO(raw), read_only=True, data_only=False)
        try:
            if book.sheetnames != ["生成信息", "原始资料", "数量段决定"]:
                raise ValueError("sheets")
            contents = {}
            for sheet in book:
                if sheet.max_row > 5001 or sheet.max_column > 2:
                    raise ValueError("size")
                cells = list(sheet.iter_rows())
                if any(
                    c.data_type == "f" or not isinstance(c.value, str)
                    for row in cells
                    for c in row
                ):
                    raise ValueError("text")
                contents[sheet.title] = [[c.value for c in row] for row in cells]
            info = dict(contents["生成信息"])
            for label, expected in [
                ("模板版本", CONTRACT),
                ("批次ID", batch["id"]),
                ("范围ID", batch["scope_id"]),
                ("原件SHA256", batch["digest"]),
            ]:
                if info.get(label) != str(expected):
                    raise ValueError("identity")
            if not re.fullmatch(r"[1-9][0-9]{0,18}", info.get("修订", "")):
                raise ValueError("revision")
            originals = [[str(r["source_row"]), original_row(r)] for r in batch["rows"]]
            if contents["原始资料"] != [["原行ID", "原始资料JSON"], *originals]:
                raise ValueError("source")
            decisions = contents["数量段决定"]
            if (
                decisions[0] != ["原行ID", "数量段JSON"]
                or len(decisions) != len(originals) + 1
            ):
                raise ValueError("rows")
            result = []
            for original, decision in zip(originals, decisions[1:], strict=True):
                segments = json.loads(decision[1])
                if decision[0] != original[0] or not isinstance(segments, list):
                    raise ValueError("decision")
                result.append({"source_row": decision[0], "segments": segments})
            return {"expected_revision": info["修订"], "decisions": result}
        finally:
            book.close()
    except (
        ValueError,
        KeyError,
        TypeError,
        OSError,
        BadZipFile,
        ParseError,
        InvalidFileException,
    ) as exc:
        raise ApiError(
            422,
            "fba_review_invalid",
            "请使用本批次导出的数量段核对工作簿，保留原始资料及文本ID。",
        ) from exc
