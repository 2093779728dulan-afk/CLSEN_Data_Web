import asyncio
import copy
from typing import Any

import httpx
import pytest
from app.analytics_mcp.breakdown_page import breakdown_page
from app.analytics_mcp.client import AnalyticsClient, ReadError
from app.analytics_mcp.read_budget import (
    BYTE_LIMIT,
    CALL_LIMIT,
    RESPONSE_LIMIT,
    ReadBudgets,
)
from app.analytics_mcp.server import create_server
from mcp.shared.memory import create_connected_server_and_client_session
from tests.unit.analytics.test_sales_mcp import source


def test_budget_counts_attempts_binds_actor_and_caps_bytes() -> None:
    budgets = ReadBudgets()
    ref = budgets.reserve(None, "actor1", start=True)
    with pytest.raises(ReadError, match="scope_mismatch"):
        budgets.reserve(ref, "actor2", start=False)
    with pytest.raises(ReadError, match="read_budget_exhausted"):
        budgets.consume(ref, RESPONSE_LIMIT + 1)
    with pytest.raises(ReadError, match="read_budget_exhausted"):
        budgets.consume(ref, 1)
    ref = budgets.reserve(None, "actor1", start=True)
    budgets.consume(ref, RESPONSE_LIMIT)
    budgets.consume(ref, BYTE_LIMIT - RESPONSE_LIMIT)
    with pytest.raises(ReadError, match="read_budget_exhausted"):
        budgets.reserve(ref, "actor1", start=False)
    another = budgets.reserve(None, "actor1", start=True)
    for _ in range(CALL_LIMIT - 1):
        budgets.reserve(another, "actor1", start=False)
    with pytest.raises(ReadError, match="read_budget_exhausted"):
        budgets.reserve(another, "actor1", start=False)
    budgets.reads[another].expires = 0
    with pytest.raises(ReadError, match="read_budget_expired"):
        budgets.reserve(another, "actor1", start=False)
    with pytest.raises(ReadError, match="read_budget_expired"):
        budgets.consume(another, 1)


def test_breakdown_pages_conserve_groups_identities_and_bind_page_size() -> None:
    value: dict[str, Any] = {
        "snapshot": "a" * 64,
        "periods": [],
        "sku_identities": [{"sku_id": "1"}, {"sku_id": "2"}],
    }
    for day in ["2026-09-01", "2026-09-02"]:
        value["periods"].append(
            {
                "from_date": day,
                "to_date": day,
                "groups": [
                    {
                        "key": str(n),
                        "sku_ids": [str(n)],
                        "values": {"units": n, "returns": None},
                    }
                    for n in [1, 2]
                ],
            }
        )
    original = copy.deepcopy(value)
    first = breakdown_page(value, page=1, page_size=3, expected_snapshot=None)
    second = breakdown_page(
        value, page=2, page_size=3, expected_snapshot=first["snapshot"]
    )
    assert [
        g["key"] for p in first["periods"] + second["periods"] for g in p["groups"]
    ] == ["1", "2", "1", "2"]
    assert first["has_more"] and not second["has_more"]
    assert second["sku_identities"] == [{"sku_id": "2"}]
    assert second["periods"][0]["groups"][0]["values"]["returns"] is None
    assert value == original
    with pytest.raises(ReadError, match="analytics_revision_conflict"):
        breakdown_page(value, page=2, page_size=2, expected_snapshot=first["snapshot"])


def test_official_sdk_budget_reference_and_paged_breakdown() -> None:
    async def run() -> None:
        async with (
            httpx.AsyncClient(
                transport=httpx.MockTransport(source), base_url="http://synthetic"
            ) as http,
            create_connected_server_and_client_session(
                create_server(AnalyticsClient(http, expected_site_id="1"))
            ) as session,
        ):
            args = {
                "style_id": "1",
                "from_date": "2026-11-23",
                "to_date": "2026-11-23",
            }
            first = await session.call_tool(
                "get_sales_analysis", args | {"start_read_budget": True}
            )
            assert not first.isError and first.meta is not None
            assert first.structuredContent is not None
            assert first.structuredContent["read_budget"] == first.meta["read_budget"]
            ref = first.structuredContent["read_budget"]["reference"]
            paged = await session.call_tool(
                "get_sales_analysis",
                args
                | {
                    "read_budget_reference": ref,
                    "result_view": "breakdown",
                    "dimension": "sku",
                    "breakdown_page": 1,
                    "breakdown_page_size": 1,
                },
            )
            assert not paged.isError and paged.structuredContent is not None
            assert (
                paged.structuredContent["schema_version"]
                == "clsen-sales-breakdown-page-v1"
            )
            assert paged.meta is not None
            assert paged.meta["read_budget"]["calls_used"] == 2
            for _ in range(CALL_LIMIT - 2):
                result = await session.call_tool(
                    "get_sales_analysis", args | {"read_budget_reference": ref}
                )
                assert not result.isError
            blocked = await session.call_tool(
                "get_sales_analysis", args | {"read_budget_reference": ref}
            )
            assert (
                blocked.isError
                and blocked.structuredContent is not None
                and blocked.structuredContent["error"]["code"]
                == "read_budget_exhausted"
            )

    asyncio.run(run())


def test_concurrent_sdk_calls_cannot_overdraw_a_shared_attempt_budget() -> None:
    async def run() -> None:
        async with (
            httpx.AsyncClient(
                transport=httpx.MockTransport(source), base_url="http://synthetic"
            ) as http,
            create_connected_server_and_client_session(
                create_server(AnalyticsClient(http, expected_site_id="1"))
            ) as session,
        ):
            args = {"style_id": "1", "from_date": "2026-11-23", "to_date": "2026-11-23"}
            first = await session.call_tool(
                "get_sales_analysis", args | {"start_read_budget": True}
            )
            assert first.meta is not None
            reference = first.meta["read_budget"]["reference"]
            results = await asyncio.gather(
                *(
                    session.call_tool(
                        "get_sales_analysis",
                        args
                        | {
                            "read_budget_reference": reference,
                        },
                    )
                    for _ in range(20)
                )
            )
            assert sum(not result.isError for result in results) == CALL_LIMIT - 1
            assert all(
                result.structuredContent is not None
                and result.structuredContent["error"]["code"] == "read_budget_exhausted"
                for result in results
                if result.isError
            )

    asyncio.run(run())
