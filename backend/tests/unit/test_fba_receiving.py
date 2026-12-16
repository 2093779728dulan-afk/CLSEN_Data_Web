from io import BytesIO

import openpyxl  # type: ignore[import-untyped]
import pytest
from app.api.errors import ApiError
from app.production.fba_receiving import (
    export_receiving,
    manual_rows,
    parse_receiving,
)


def test_manual_without_fba_retains_date_quality_and_distinct_document() -> None:
    line = {
        "line_id": "1",
        "sku_id": "1001",
        "quantity": "3",
        "quality": "PENDING",
        "source_document": "SIM receipt 001",
    }
    first = manual_rows({"business_date": "2026-11-05", "lines": [line]})
    row = first["rows"][0]
    assert row["occurred_at"] == "" and row["raw"]["Reference ID"] == ""
    assert row["business_date"] == "2026-11-05"
    assert row["quality"] == "PENDING" and row["raw"]["Disposition"] == "PENDING"
    other = manual_rows(
        {
            "business_date": "2026-11-05",
            "lines": [{**line, "source_document": "SIM receipt 002"}],
        }
    )
    assert row["fingerprint"] != other["rows"][0]["fingerprint"]


@pytest.mark.parametrize(
    "change",
    [
        {"quantity": "0"},
        {"quality": ""},
        {"sku_id": ""},
        {"business_date": "2026-02-30"},
        {"occurred_at": "2026-11-05T00:00:00"},
    ],
)
def test_manual_does_not_invent_missing_facts(change: dict[str, str]) -> None:
    with pytest.raises(ApiError):
        manual_rows(
            {
                "lines": [
                    {
                        "line_id": "1",
                        "sku_id": "1001",
                        "quantity": "3",
                        "quality": "QUALIFIED",
                        "business_date": "2026-11-05",
                        **change,
                    }
                ]
            }
        )


def test_receiving_workbook_preserves_ids_and_only_edits_draft_decisions() -> None:
    row = manual_rows(
        {
            "business_date": "2026-11-05",
            "lines": [
                {
                    "line_id": "1",
                    "sku_id": "1001",
                    "quantity": "10",
                    "quality": "QUALIFIED",
                }
            ],
        }
    )["rows"][0]
    batch = {
        "id": "22",
        "scope_id": "1",
        "revision": "3",
        "digest": "a" * 64,
        "rows": [row],
        "decisions": [
            {
                "source_row": "1",
                "segments": [{"segment_key": "first", "mode": "NEW", "units": "3"}],
            }
        ],
    }
    raw = export_receiving(batch)
    result = parse_receiving(raw, batch)
    assert result["expected_revision"] == "3"
    assert result["decisions"][0]["segments"][0]["units"] == "3"
    book = openpyxl.load_workbook(BytesIO(raw))
    book["生成信息"]["B3"] = "2"
    out = BytesIO()
    book.save(out)
    with pytest.raises(ApiError):
        parse_receiving(out.getvalue(), batch)
    book["生成信息"]["B3"] = "1"
    book["数量段决定"]["B2"] = "=1+1"
    out = BytesIO()
    book.save(out)
    with pytest.raises(ApiError):
        parse_receiving(out.getvalue(), batch)


def test_manual_template_is_explicit_and_never_a_fallback_for_official_errors() -> None:
    import csv
    from io import StringIO

    from app.production.fba_receiving import (
        CONTRACT,
        MANUAL_HEADERS,
        is_manual_template,
        manual_template,
        parse_manual_template,
    )

    assert is_manual_template(manual_template())
    output = StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(MANUAL_HEADERS)
    writer.writerow(
        [
            CONTRACT,
            "1",
            "1001",
            "2026-12-15",
            "4",
            "PENDING",
            "",
            "SIM receipt document line 1",
            "",
        ]
    )
    raw = output.getvalue().encode("utf-8-sig")
    payload = parse_manual_template(raw)
    assert payload["lines"][0]["reference_number"] == ""
    assert manual_rows(payload)["rows"][0]["quality"] == "PENDING"
    assert not is_manual_template(b"Date,broken official CSV")
    with pytest.raises(ApiError):
        parse_manual_template(raw.replace(CONTRACT.encode(), b"unknown-version"))


def test_invalid_receiving_workbook_returns_a_source_error() -> None:
    with pytest.raises(ApiError):
        parse_receiving(b"not a workbook", {})


def test_contract_recognized_before_analysis_and_null_stays_legacy() -> None:
    from app.production.fba_receiving import CONTRACT, is_receiving_batch

    assert not is_receiving_batch({"draft_payload": None, "decisions": []})
    assert is_receiving_batch(
        {"draft_payload": {"contract_version": CONTRACT}, "decisions": []}
    )
