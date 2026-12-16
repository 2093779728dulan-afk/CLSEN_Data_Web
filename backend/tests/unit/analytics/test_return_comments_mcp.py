import asyncio
import json

import httpx
import pytest
from app.analytics.return_comments import (
    CommentCounts,
    CommentItem,
    ReturnCommentsQuery,
    ReturnCommentsResponse,
)
from app.analytics_mcp.client import AnalyticsClient, ReadError
from app.analytics_mcp.server import create_server
from mcp.shared.memory import create_connected_server_and_client_session
from mcp.types import TextContent


def notes(
    query: ReturnCommentsQuery, *, can_read: bool = True
) -> ReturnCommentsResponse:
    summary = CommentCounts(
        valid_records=3,
        return_units=6,
        with_comment_records=2,
        with_comment_units=5,
        without_comment_records=1,
    )
    item = CommentItem(
        source_key_id=query.source_key_id or "1",
        version_id="2",
        report_date=query.from_date,
        style_id="1",
        style_code="DEMO",
        sku_id="11",
        standard_color="White",
        standard_size="XS",
        reason_code="APPAREL_TOO_SMALL",
        reason_label="synthetic",
        quantity=2,
        text="synthetic fit note",
        text_offset=query.text_offset,
        total_chars=18,
        text_truncated=False,
        next_text_offset=None,
    )
    return ReturnCommentsResponse(
        site_id="1",
        site_code="synthetic",
        report_source_scope_id="1",
        query=query,
        snapshot="a" * 64,
        can_read_text=can_read,
        summary=summary if query.view == "summary" else None,
        items=[] if query.view == "summary" else [item],
        is_sample=query.view == "previews",
        source_versions={},
        missing_return_dates=[],
        unmapped_sku_count=0,
        platform_identity_state="not_checked",
        limitations=[],
    )


def handler(request: httpx.Request) -> httpx.Response:
    if request.url.path == "/api/auth/me":
        return httpx.Response(200, json={"id": 1, "roles": ["data_manager"]})
    assert request.url.path == "/api/dashboard/return-comments"
    args: dict[str, object] = dict(request.url.params)
    for key in ("style_ids", "sku_ids"):
        if key in args:
            args[key] = request.url.params.get_list(key)
    return httpx.Response(
        200,
        json=notes(ReturnCommentsQuery.model_validate(args)).model_dump(mode="json"),
    )


def test_sdk_metadata_explicit_text_and_five_read_budget() -> None:
    async def run() -> None:
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(handler)
        ) as http:
            client = AnalyticsClient(
                http, expected_site_id="1", require_dedicated_viewer=False
            )
            async with create_connected_server_and_client_session(
                create_server(client)
            ) as session:
                await session.initialize()
                args = {
                    "from_date": "2026-07-01",
                    "to_date": "2026-09-30",
                    "style_ids": ["1"],
                    "sku_ids": ["11"],
                }
                summary = await session.call_tool("read_sales_return_comments", args)
                assert not summary.isError, summary
                assert summary.structuredContent is not None
                assert summary.structuredContent["items"] == []
                assert summary.structuredContent["summary"]["return_units"] == 6
                args["read_reference"] = summary.structuredContent["read_reference"]
                preview = await session.call_tool(
                    "read_sales_return_comments",
                    args | {"view": "previews", "expected_snapshot": "a" * 64},
                )
                assert not preview.isError, preview
                for _ in range(2):
                    assert not (
                        await session.call_tool(
                            "read_sales_return_comments",
                            args | {"view": "previews", "expected_snapshot": "a" * 64},
                        )
                    ).isError
                capped_preview = await session.call_tool(
                    "read_sales_return_comments",
                    args | {"view": "previews", "expected_snapshot": "a" * 64},
                )
                assert capped_preview.isError
                detail_args = args | {
                    "view": "detail",
                    "expected_snapshot": "a" * 64,
                    "source_key_id": "1",
                }
                for _ in range(5):
                    result = await session.call_tool(
                        "read_sales_return_comments", detail_args
                    )
                    assert not result.isError, result
                    assert result.structuredContent is not None
                    assert isinstance(result.content[0], TextContent)
                    assert (
                        json.loads(result.content[0].text) == result.structuredContent
                    )
                denied = await session.call_tool(
                    "read_sales_return_comments", detail_args
                )
                assert denied.isError and denied.structuredContent is not None
                assert (
                    denied.structuredContent["error"]["code"]
                    == "comment_read_budget_exhausted"
                )
                assert denied.structuredContent["error"]["retryable"] is False
                assert (
                    denied.structuredContent["error"]["next_action"]
                    == "stop_current_read"
                )

    asyncio.run(run())


@pytest.mark.parametrize("corruption", ["site", "query", "oversize", "leaked_summary"])
def test_comment_client_rejects_wrong_scope_selection_size_or_summary_text(
    corruption: str,
) -> None:
    async def run() -> None:
        args = {"from_date": "2026-07-01", "to_date": "2026-09-30"}

        def corrupt(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/api/auth/me":
                return httpx.Response(200, json={"id": 1, "roles": ["viewer"]})
            result = notes(ReturnCommentsQuery.model_validate(args)).model_dump(
                mode="json"
            )
            if corruption == "site":
                result["site_id"] = "2"
            if corruption == "query":
                result["query"]["return_basis"] = "report_date"
            if corruption == "oversize":
                result["limitations"] = ["a" * 32768]
            if corruption == "leaked_summary":
                result["items"] = notes(
                    ReturnCommentsQuery.model_validate(args | {"view": "previews"})
                ).model_dump(mode="json")["items"]
            return httpx.Response(200, json=result)

        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(corrupt)
        ) as http:
            with pytest.raises(ReadError):
                await AnalyticsClient(http, expected_site_id="1").return_comments(args)

    asyncio.run(run())


def test_old_restricted_sample_cannot_read_comments() -> None:
    async def run() -> None:
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(handler)
        ) as http:
            client = AnalyticsClient(
                http,
                expected_site_id="1",
                allowed_selection=json.dumps(
                    {
                        "style_id": "1",
                        "from_date": "2026-07-01",
                        "to_date": "2026-09-30",
                    }
                ),
            )
            with pytest.raises(ReadError, match="selection_not_allowed"):
                await client.return_comments(
                    {"from_date": "2026-07-01", "to_date": "2026-09-30"}
                )

    asyncio.run(run())
