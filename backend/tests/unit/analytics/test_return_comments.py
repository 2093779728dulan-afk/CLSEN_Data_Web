from datetime import date

import pytest
from app.analytics.return_comments import (
    PREVIEW_BYTES,
    CommentItem,
    ReturnCommentsQuery,
    ReturnCommentsResponse,
    clip_utf8,
    pack_items,
    wire_size,
)
from pydantic import ValidationError


def query(**kwargs: object) -> ReturnCommentsQuery:
    return ReturnCommentsQuery.model_validate(
        {
            "from_date": "2026-07-01",
            "to_date": "2026-09-30",
            **kwargs,
        }
    )


@pytest.mark.parametrize(
    "kwargs",
    [
        {"page_size": 21},
        {"page": 4},
        {"offset": 41},
        {"view": "previews", "page": 2, "offset": 10},
        {"view": "previews", "offset": 10},
        {"view": "detail", "source_key_id": "1"},
        {"view": "detail", "expected_snapshot": "a" * 64},
        {"style_ids": ["1", "1"]},
        {"reason_code": ""},
        {"to_date": "2028-01-01"},
    ],
)
def test_invalid_comment_reads_are_rejected(kwargs: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        query(**kwargs)


def test_reason_null_and_empty_remain_distinct() -> None:
    assert query(filter_reason=True).reason_code is None
    assert query(filter_reason=True, reason_code="").reason_code == ""


def test_utf8_clip_does_not_split_a_character() -> None:
    assert clip_utf8("中🙂a", 6) == "中"
    assert clip_utf8("中🙂a", 7) == "中🙂"


def test_page_bytes_trim_without_skipping_and_stop_at_three_pages() -> None:
    response = ReturnCommentsResponse(
        site_id="1",
        site_code="synthetic",
        report_source_scope_id="1",
        query=query(view="previews", page_size=20),
        snapshot="a" * 64,
        can_read_text=True,
        source_versions={},
        missing_return_dates=[],
        unmapped_sku_count=0,
        platform_identity_state="not_checked",
        limitations=[],
    )
    item = CommentItem(
        source_key_id="1",
        version_id="1",
        report_date=date(2026, 9, 1),
        style_id="1",
        style_code="DEMO",
        sku_id="1",
        standard_color="White",
        standard_size="M",
        reason_code="A",
        reason_label="synthetic",
        quantity=2,
        text="中" * 300,
        text_offset=0,
        total_chars=300,
        text_truncated=False,
        next_text_offset=None,
    )
    # Long metadata is budgeted too, rather than counting only text characters.
    items = [
        item.model_copy(
            update={"source_key_id": str(i + 1), "reason_label": "中" * 400}
        )
        for i in range(20)
    ]
    packed = pack_items(response, items, more=True)
    assert 0 < len(packed.items) < 20
    assert packed.next_offset == len(packed.items)
    assert wire_size(packed) <= PREVIEW_BYTES
    final = response.model_copy(
        update={
            "query": query(
                view="previews",
                page=3,
                offset=20,
                page_size=20,
                expected_snapshot="a" * 64,
            )
        }
    )
    exhausted = pack_items(final, [item], more=True)
    assert exhausted.has_more and exhausted.budget_exhausted
    assert exhausted.next_page is None and exhausted.next_offset is None
