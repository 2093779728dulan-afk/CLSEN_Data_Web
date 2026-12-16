import asyncio
import json
import subprocess
import sys
from pathlib import Path

import httpx
from app.analytics_mcp.client import AnalyticsClient
from app.analytics_mcp.common_contract import (
    CONTRACT_URI,
    CONTRACT_VERSION,
    SCHEMA_URIS,
    canonical_size,
    error_payload,
    load_bundle,
)
from app.analytics_mcp.server import PARAMETERS, create_server
from jsonschema import Draft202012Validator  # type: ignore[import-untyped]
from mcp.shared.memory import create_connected_server_and_client_session
from mcp.types import TextContent, TextResourceContents
from pydantic import AnyUrl
from tests.unit.analytics.test_sales_mcp import source


def test_pinned_common_contract_matches_sales_models() -> None:
    root = Path(__file__).resolve().parents[4]
    result = subprocess.run(
        [
            sys.executable,
            "-X",
            "utf8",
            str(root / "scripts/mcp_contracts.py"),
            "--profile",
            "sales",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=root,
    )
    assert result.returncode == 0, result.stderr


def test_shared_semantic_cases_for_errors_and_size_aliases() -> None:
    bundle = load_bundle()
    for case in bundle["conformance_cases"]["errors"]:
        payload = error_payload(case["code"], "clsen-sales-analytics")
        Draft202012Validator(bundle["schemas"]["error"]).validate(payload)
        assert payload["error"]["next_action"] == case["action"]
        assert payload["error"]["retryable"] is False
    for case in bundle["conformance_cases"]["sizes"]:
        assert canonical_size(case["original"]) == case["display"]


def test_official_sdk_contract_metadata_resources_and_legacy_success_shape() -> None:
    async def run() -> None:
        async with (
            httpx.AsyncClient(
                transport=httpx.MockTransport(source), base_url="http://synthetic"
            ) as http,
            create_connected_server_and_client_session(
                create_server(AnalyticsClient(http, expected_site_id="1"))
            ) as session,
        ):
            tools = (await session.list_tools()).tools
            assert {tool.name for tool in tools} == set(PARAMETERS)
            assert all(
                tool.meta
                and tool.meta["clsen"]["common_contract_version"] == CONTRACT_VERSION
                and tool.meta["clsen"].get("service") == "clsen-sales-analytics"
                for tool in tools
            )
            contract = await session.read_resource(AnyUrl(CONTRACT_URI))
            contract_text = contract.contents[0]
            assert isinstance(contract_text, TextResourceContents)
            descriptor = json.loads(contract_text.text)
            assert descriptor["service"] == "clsen-sales-analytics"
            assert "compare_product_skus" not in descriptor["available_tools"]
            schema_resource = await session.read_resource(AnyUrl(SCHEMA_URIS["error"]))
            schema_text = schema_resource.contents[0]
            assert isinstance(schema_text, TextResourceContents)
            schema = json.loads(schema_text.text)
            error = await session.call_tool(
                "get_sales_analysis",
                {
                    "style_id": "1",
                    "from_date": "2026-11-23",
                    "to_date": "2026-11-23",
                    "sku_id": "11",
                    "expected_snapshot": "2" * 64,
                },
            )
            assert error.isError
            assert isinstance(error.content[0], TextContent)
            assert isinstance(error.structuredContent, dict)
            assert error.structuredContent == json.loads(error.content[0].text)
            Draft202012Validator(schema).validate(error.structuredContent)
            assert error.structuredContent["error"]["next_action"] == "restart_read"
            # Invalid input may be rejected by the SDK before business handling.
            invalid = await session.call_tool("get_sales_analysis", {"style_id": "1"})
            assert invalid.isError
            result = await session.call_tool(
                "get_sales_analysis",
                {
                    "style_id": "1",
                    "from_date": "2026-11-23",
                    "to_date": "2026-11-23",
                    "sku_id": "11",
                },
            )
            assert not result.isError
            assert isinstance(result.content[0], TextContent)
            assert isinstance(result.structuredContent, dict)
            assert result.structuredContent == json.loads(result.content[0].text)
            assert result.structuredContent["summary"]["values"]["units"] == 20

    asyncio.run(run())
