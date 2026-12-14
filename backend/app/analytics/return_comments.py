"""Explicit, bounded reading of return notes, separate from quantity facts."""

import json
from datetime import date
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

StableId = Annotated[str, Field(pattern=r"^[1-9][0-9]*$")]
Snapshot = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
PREVIEW_BYTES = 32_768
DETAIL_BYTES = 16_384
# Applied in SQL before substring, so a segment boundary cannot split an email
# or phone number before filtering. This is pattern filtering, not PII certification.
REDACTION_PATTERNS = (
    r"[[:alnum:]_.%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}",
    r"[[:digit:]]{3}-[[:digit:]]{7}-[[:digit:]]{7}",
    r"\+?[[:digit:]][[:digit:] ()-]{7,}[[:digit:]]",
)


class CommentModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ReturnCommentsQuery(CommentModel):
    from_date: date
    to_date: date
    style_ids: list[StableId] = Field(default_factory=list, max_length=50)
    sku_ids: list[StableId] = Field(default_factory=list, max_length=50)
    return_basis: Literal["event_date", "report_date"] = "event_date"
    dimension: Literal["style", "sku"] = "style"
    include_inactive: bool = False
    filter_reason: bool = False
    reason_code: str | None = Field(default=None, max_length=100)
    view: Literal["summary", "previews", "detail"] = "summary"
    page_size: int = Field(default=10, ge=1, le=20)
    page: int = Field(default=1, ge=1, le=3)
    offset: int = Field(default=0, ge=0, le=40)
    source_key_id: StableId | None = None
    text_offset: int = Field(default=0, ge=0)
    expected_snapshot: Snapshot | None = None
    read_reference: Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")] | None = None

    @model_validator(mode="after")
    def selection(self) -> Self:
        if not 0 <= (self.to_date - self.from_date).days < 366:
            raise ValueError("Select 1 to 366 consecutive days")
        if any(len(ids) != len(set(ids)) for ids in (self.style_ids, self.sku_ids)):
            raise ValueError("Duplicate object IDs")
        if not self.filter_reason and self.reason_code is not None:
            raise ValueError("reason_code requires filter_reason")
        if self.view == "detail":
            if self.source_key_id is None or self.expected_snapshot is None:
                raise ValueError("Detail requires its scoped source ID and snapshot")
        elif self.source_key_id is not None or self.text_offset:
            raise ValueError("Text selectors apply only to detail")
        if self.view != "previews" and (self.page != 1 or self.offset):
            raise ValueError("Pagination applies only to previews")
        if self.view == "previews" and (
            (self.page == 1 and self.offset != 0)
            or (self.page > 1 and (not self.offset or not self.expected_snapshot))
            or self.offset > (self.page - 1) * self.page_size
        ):
            raise ValueError("Keep the returned offset, page and snapshot")
        return self


class CommentCounts(CommentModel):
    valid_records: int = Field(ge=0)
    return_units: int = Field(ge=0)
    with_comment_records: int = Field(ge=0)
    with_comment_units: int = Field(ge=0)
    without_comment_records: int = Field(ge=0)

    @model_validator(mode="after")
    def conserved(self) -> Self:
        if (
            self.valid_records
            != self.with_comment_records + self.without_comment_records
        ):
            raise ValueError("Comment record counts do not reconcile")
        if self.with_comment_units > self.return_units:
            raise ValueError("Comment units exceed total return units")
        return self


class CommentGroup(CommentCounts):
    sku_id: str
    reason_code: str | None


class CommentItem(CommentModel):
    source_key_id: str
    version_id: str
    report_date: date
    style_id: str
    style_code: str
    sku_id: str
    standard_color: str
    standard_size: str
    reason_code: str | None
    reason_label: str
    quantity: int = Field(ge=0)
    text: str
    text_offset: int = Field(ge=0)
    total_chars: int = Field(ge=0)
    text_truncated: bool
    next_text_offset: int | None

    @model_validator(mode="after")
    def segment(self) -> Self:
        end = self.text_offset + len(self.text)
        if end > self.total_chars or len(self.text.encode()) > 8192:
            raise ValueError("Invalid comment segment")
        if self.text_truncated != (end < self.total_chars):
            raise ValueError("Missing text truncation state")
        if self.next_text_offset != (end if self.text_truncated else None):
            raise ValueError("Invalid next text offset")
        return self


class ReturnCommentsResponse(CommentModel):
    schema_version: Literal["clsen-return-comments-v1"] = "clsen-return-comments-v1"
    site_id: str
    site_code: str
    report_source_scope_id: str
    query: ReturnCommentsQuery
    snapshot: str
    read_reference: str | None = None
    can_read_text: bool
    summary: CommentCounts | None = None
    groups: list[CommentGroup] = Field(default_factory=list, max_length=20)
    groups_truncated: bool = False
    items: list[CommentItem] = Field(default_factory=list, max_length=20)
    has_more: bool = False
    next_offset: int | None = None
    next_page: int | None = None
    budget_exhausted: bool = False
    is_sample: bool = False
    text_processing: Literal["pattern_filtered_not_verified"] = (
        "pattern_filtered_not_verified"
    )
    source_versions: dict[str, str]
    missing_return_dates: list[date]
    unmapped_sku_count: int = Field(ge=0)
    platform_identity_state: str
    limitations: list[str]

    @model_validator(mode="after")
    def bounded_view(self) -> Self:
        if self.query.view == "summary":
            if self.summary is None or self.items:
                raise ValueError("Summary must not include comment text")
        elif not self.can_read_text:
            raise ValueError("Text requires existing privileged access")
        if len(self.items) > (
            1 if self.query.view == "detail" else self.query.page_size
        ):
            raise ValueError("Too many comment items")
        if any(
            len(item.text) > (300 if self.query.view == "previews" else 2048)
            for item in self.items
        ):
            raise ValueError("Comment text exceeds view limit")
        if self.query.view == "previews":
            exhausted = self.has_more and self.query.page == 3
            more = self.has_more and not exhausted
            if (
                self.budget_exhausted != exhausted
                or self.next_page != (self.query.page + 1 if more else None)
                or self.next_offset
                != (self.query.offset + len(self.items) if more else None)
            ):
                raise ValueError("Inconsistent preview continuation")
        if self.query.view == "detail" and any(
            item.source_key_id != self.query.source_key_id for item in self.items
        ):
            raise ValueError("Wrong comment detail")
        if any(
            (self.query.style_ids and item.style_id not in self.query.style_ids)
            or (self.query.sku_ids and item.sku_id not in self.query.sku_ids)
            or (self.query.filter_reason and item.reason_code != self.query.reason_code)
            for item in self.items
        ):
            raise ValueError("Comment outside selected scope")
        return self


def wire_size(value: ReturnCommentsResponse) -> int:
    # Also bounds the JSON text emitted by the MCP server (not JSON-RPC framing).
    return len(json.dumps(value.model_dump(mode="json"), ensure_ascii=False).encode())


def clip_utf8(text: str, max_bytes: int) -> str:
    return text.encode()[:max_bytes].decode("utf-8", errors="ignore")


def pack_items(
    result: ReturnCommentsResponse, items: list[CommentItem], *, more: bool
) -> ReturnCommentsResponse:
    """Advance by actually returned rows, never skip rows trimmed by byte budget."""
    accepted: list[CommentItem] = []
    for item in items:
        candidate = result.model_copy(update={"items": [*accepted, item]})
        if wire_size(candidate) > PREVIEW_BYTES - 512:
            break
        accepted.append(item)
    has_more = more or len(accepted) < len(items)
    exhausted = has_more and result.query.page == 3
    result = result.model_copy(
        update={
            "items": accepted,
            "is_sample": True,
            "has_more": has_more,
            "budget_exhausted": exhausted,
            "next_page": result.query.page + 1 if has_more and not exhausted else None,
            "next_offset": result.query.offset + len(accepted)
            if has_more and not exhausted
            else None,
        }
    )
    if (items and not accepted) or wire_size(result) > PREVIEW_BYTES:
        raise ValueError("response_too_large")
    return result
