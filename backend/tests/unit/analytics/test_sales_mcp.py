import asyncio
import json
import socket
import sys
import threading
import time
from datetime import timedelta
from pathlib import Path
from typing import NoReturn

import httpx
import pytest
import uvicorn
from app.analytics.analysis_service import field_directory
from app.analytics_mcp.client import AnalyticsClient, ReadError, validate_url
from app.analytics_mcp.consumption import CONSUMPTION_CONTRACT, CONSUMPTION_VERSION
from app.analytics_mcp.server import create_server
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from mcp.shared.exceptions import McpError
from mcp.shared.memory import create_connected_server_and_client_session
from mcp.types import (
    CancelledNotification,
    CancelledNotificationParams,
    ClientNotification,
    TextContent,
)
from pydantic import ValidationError
from tests.unit.analytics.sales_analysis_samples import (
    synthetic_analysis,
    synthetic_ledger,
)


def source(request: httpx.Request) -> httpx.Response:
    assert request.method == "GET"
    if request.url.path == "/api/auth/me":
        return httpx.Response(200, json={"id": 1, "roles": ["viewer"]})
    if request.url.path == "/api/dashboard/analysis-fields":
        return httpx.Response(
            200, json=field_directory() | {"site_id": "1", "currency": "USD"}
        )
    if request.url.path == "/api/dashboard/style-ledger":
        value = synthetic_ledger().model_dump(mode="json", by_alias=True)
        value["page"] = int(request.url.params.get("page", "1"))
        value["page_size"] = int(request.url.params.get("page_size", "30"))
        return httpx.Response(200, json=value)
    if request.url.path == "/api/dashboard/styles/1/analysis":
        params = request.url.params
        assert "sku_id" not in params or params["sku_id"] == "11"
        value = synthetic_analysis().model_dump(mode="json", by_alias=True)
        value["selected_sku_id"] = params.get("sku_id")
        value["grain"] = params.get("grain", "week")
        value["dimension"] = params.get("dimension", "total")
        if value["dimension"] != "total":
            value["periods"][0]["groups"] = [
                {
                    "key": "11",
                    "label": "Navy · M",
                    "sku_ids": ["11"],
                    "metrics": value["summary"]["metrics"],
                    "additional_metrics": {},
                    "return_reasons": value["return_reasons"],
                    "unresolved_return_rows": 0,
                }
            ]
        value["page_size"] = int(params.get("page_size", "50"))
        value["page"] = int(params.get("page", "1"))
        if (
            params.get("include_source_fields") == "true"
            and params.get("report_type") == "return_report"
        ):
            facts = [
                {
                    "report_type": "return_report",
                    "report_date": "2026-11-23",
                    "sku_id": "11",
                    "source_key_id": str(index),
                    "version_id": "2",
                    "values": {
                        "reason": code,
                        "quantity": quantity,
                        "sku": "DEMO-001-N-M",
                    },
                }
                for index, (code, quantity) in enumerate(
                    (("APPAREL_TOO_SMALL", 5), ("APPAREL_COLOR", 7), (None, 2)), 1
                )
            ]
            offset = (value["page"] - 1) * value["page_size"]
            value["observations"] = facts[offset : offset + value["page_size"]]
            value["has_more"] = offset + value["page_size"] < len(facts)
            value["next_page"] = value["page"] + 1 if value["has_more"] else None
        if params.get("expected_snapshot", "1" * 64) != "1" * 64:
            return httpx.Response(
                409, json={"error": {"code": "analytics_revision_conflict"}}
            )
        return httpx.Response(200, json=value)
    return httpx.Response(404)


def test_official_session_discovers_calls_and_rejects_bad_arguments() -> None:
    async def run() -> None:
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(source)
        ) as http:
            server = create_server(AnalyticsClient(http, expected_site_id="1"))
            async with create_connected_server_and_client_session(server) as session:
                tools = (await session.list_tools()).tools
                for tool in tools:
                    if tool.name in {"get_sales_report", "get_sales_report_brief"}:
                        assert (
                            tool.inputSchema["properties"]["comparison_dates"]["anyOf"][
                                0
                            ]["maxItems"]
                            == 30
                        )
                assert {t.name for t in tools} == {
                    "read_sales_return_comments",
                    "get_sales_field_directory",
                    "get_sales_availability",
                    "get_sales_report",
                    "get_sales_report_brief",
                    "get_sales_identity_links",
                    "list_sales_products",
                    "get_sales_analysis",
                    "read_sales_source_fields",
                }
                assert all(
                    t.annotations is not None
                    and t.annotations.readOnlyHint
                    and t.inputSchema["additionalProperties"] is False
                    for t in tools
                )
                directory = await session.call_tool("get_sales_field_directory", {})
                assert directory.structuredContent is not None
                assert directory.structuredContent["facts_included"] is False
                discovered = await session.call_tool(
                    "list_sales_products",
                    {"from_date": "2026-11-23", "to_date": "2026-11-23"},
                )
                assert not discovered.isError
                assert discovered.structuredContent is not None
                assert discovered.structuredContent["items"][0]["style_id"] == "1"
                params = {
                    "style_id": "1",
                    "from_date": "2026-11-23",
                    "to_date": "2026-11-23",
                    "sku_id": "11",
                }
                result = await session.call_tool("get_sales_analysis", params)
                assert not result.isError
                data = result.structuredContent
                assert data is not None
                assert data["summary"]["values"]["returns"] == 14
                assert {
                    r["code"]: r["quantity"] for r in data["summary"]["return_reasons"]
                } == {
                    "APPAREL_TOO_SMALL": 5,
                    "APPAREL_COLOR": 7,
                    None: 2,
                }
                assert isinstance(result.content[0], TextContent)
                assert json.loads(result.content[0].text) == data
                assert data["summary"]["values"]["units"] == 20
                assert "periods" not in data and "variants" not in data
                assert data["summary"]["values"].keys() == {"units", "returns"}
                assert "sales" not in json.dumps(data["summary"])
                for result_view, dimension in (
                    ("trend", "total"),
                    ("breakdown", "sku"),
                ):
                    shaped = await session.call_tool(
                        "get_sales_analysis",
                        params
                        | {
                            "result_view": result_view,
                            "dimension": dimension,
                        },
                    )
                    assert not shaped.isError
                    assert shaped.structuredContent is not None
                    assert "summary" not in shaped.structuredContent
                    assert len(shaped.structuredContent["periods"]) == 1
                raw = await session.call_tool(
                    "read_sales_source_fields",
                    params | {"report_type": "business_report"},
                )
                assert not raw.isError
                assert raw.structuredContent is not None
                assert "summary" not in raw.structuredContent
                observed = []
                for page in (1, 2, 3):
                    page_result = await session.call_tool(
                        "read_sales_source_fields",
                        params
                        | {
                            "report_type": "return_report",
                            "page_size": 1,
                            "page": page,
                            **({"expected_snapshot": "1" * 64} if page > 1 else {}),
                        },
                    )
                    assert not page_result.isError
                    assert page_result.structuredContent is not None
                    observed.extend(page_result.structuredContent["observations"])
                    assert page_result.structuredContent["has_more"] == (page < 3)
                assert len({row["source_key_id"] for row in observed}) == 3
                assert sum(row["values"]["quantity"] for row in observed) == 14
                for changed in (
                    {"sql": "DROP TABLE users"},
                    {"sku_id": 11},
                    {"from_date": "2026-11-24"},
                ):
                    assert (
                        await session.call_tool("get_sales_analysis", params | changed)
                    ).isError
                assert (
                    await session.call_tool(
                        "read_sales_source_fields",
                        params | {"report_type": "business_report", "page": 2},
                    )
                ).isError
                assert (
                    await session.call_tool(
                        "get_sales_analysis", params | {"expected_snapshot": "2" * 64}
                    )
                ).isError

    asyncio.run(run())


@pytest.mark.parametrize(
    ("roles", "site", "expected"),
    [
        (["admin"], "1", "dedicated_viewer_required"),
        (["viewer"], "2", "scope_mismatch"),
    ],
)
def test_scope_and_admin_credentials_rejected(
    roles: list[str], site: str, expected: str
) -> None:
    async def run() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/api/auth/me":
                return httpx.Response(200, json={"id": 1, "roles": roles})
            return source(request)

        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(handler)
        ) as http:
            with pytest.raises(ReadError, match=expected):
                await AnalyticsClient(http, expected_site_id=site).fields()

    asyncio.run(run())


def test_revocation_is_checked_on_every_tool_and_timeout_is_not_empty_data() -> None:
    async def run() -> None:
        calls = 0

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal calls
            if request.url.path == "/api/auth/me":
                calls += 1
                if calls > 1:
                    return httpx.Response(401)
            return source(request)

        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(handler)
        ) as http:
            client = AnalyticsClient(http, expected_site_id="1")
            await client.fields()
            with pytest.raises(ReadError, match="unauthenticated"):
                await client.fields()

        def timeout(request: httpx.Request) -> NoReturn:
            raise httpx.ReadTimeout("secret upstream context", request=request)

        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(timeout)
        ) as http:
            with pytest.raises(ReadError, match=r"^upstream_timeout$"):
                await AnalyticsClient(http, expected_site_id="1").fields()

    asyncio.run(run())


def test_directory_pages_preserve_all_definitions_and_bind_selection() -> None:
    async def run() -> None:
        principal = 1

        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/api/auth/me":
                return httpx.Response(200, json={"id": principal, "roles": ["viewer"]})
            return source(request)

        async with (
            httpx.AsyncClient(
                base_url="http://127.0.0.1", transport=httpx.MockTransport(handler)
            ) as http,
            create_connected_server_and_client_session(
                create_server(AnalyticsClient(http, expected_site_id="1"))
            ) as session,
        ):
            first = await session.call_tool("get_sales_field_directory", {})
            assert not first.isError
            page = first.structuredContent
            assert page is not None
            assert len(page["fields"]) == 10
            assert page["total_fields"] == 35
            assert page["facts_included"] is False
            snapshot = page["snapshot"]
            observed = list(page["fields"])
            page_bytes = [len(json.dumps(page, ensure_ascii=False).encode())]
            while page["has_more"]:
                result = await session.call_tool(
                    "get_sales_field_directory",
                    {"page": page["next_page"], "expected_snapshot": snapshot},
                )
                assert not result.isError
                page = result.structuredContent
                assert page is not None and page["snapshot"] == snapshot
                observed.extend(page["fields"])
                page_bytes.append(len(json.dumps(page, ensure_ascii=False).encode()))
            assert page["next_page"] is None
            assert observed == field_directory()["fields"]
            assert len({(f["report_type"], f["key"]) for f in observed}) == 35
            # Compare equivalent content: the first page includes reading notes.
            complete = field_directory() | {
                "site_id": "1",
                "currency": "USD",
                "consumption_contract": CONSUMPTION_CONTRACT,
                "consumption_contract_version": CONSUMPTION_VERSION,
            }
            assert max(page_bytes) < len(
                json.dumps(complete, ensure_ascii=False).encode()
            )
            selected = await session.call_tool(
                "get_sales_field_directory",
                {
                    "report_type": "return_report",
                    "field_keys": ["reason", "quantity", "customer_comments"],
                },
            )
            assert not selected.isError and selected.structuredContent is not None
            fields = selected.structuredContent["fields"]
            assert {f["key"] for f in fields} == {
                "reason",
                "quantity",
                "customer_comments",
            }
            assert all(f["report_type"] == "return_report" for f in fields)
            restricted = next(f for f in fields if f["key"] == "customer_comments")
            assert restricted["access"] == "restricted_not_exposed"
            assert restricted["read_path"] is None
            for arguments, code in (
                ({"page": 2}, "analytics_revision_conflict"),
                ({"field_keys": ["nonexistent"]}, "invalid_request"),
                (
                    {
                        "page": 2,
                        "report_type": "return_report",
                        "expected_snapshot": snapshot,
                    },
                    "analytics_revision_conflict",
                ),
            ):
                result = await session.call_tool("get_sales_field_directory", arguments)
                assert result.isError
                assert result.structuredContent is not None
                assert result.structuredContent["error"]["code"] == code
            # Schema bounds are rejected by the official SDK before the handler.
            assert (
                await session.call_tool("get_sales_field_directory", {"page_size": 36})
            ).isError
            principal = 2
            changed = await session.call_tool(
                "get_sales_field_directory",
                {"page": 2, "expected_snapshot": snapshot},
            )
            assert changed.isError and changed.structuredContent is not None
            assert (
                changed.structuredContent["error"]["code"]
                == "analytics_revision_conflict"
            )

    asyncio.run(run())


def test_sdk_cancellation_releases_upstream_and_keeps_session_usable() -> None:
    async def run() -> None:
        started, cancelled, block = asyncio.Event(), asyncio.Event(), asyncio.Event()
        request_id: str | int | None = None
        analysis_requests = 0

        async def handler(request: httpx.Request) -> httpx.Response:
            nonlocal request_id, analysis_requests
            if request.url.path.endswith("/analysis"):
                analysis_requests += 1
                request_id = server.request_context.request_id
                started.set()
                try:
                    await block.wait()
                finally:
                    cancelled.set()
            return source(request)

        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(handler)
        ) as http:
            server = create_server(AnalyticsClient(http, expected_site_id="1"))
            async with create_connected_server_and_client_session(server) as session:
                task = asyncio.create_task(
                    session.call_tool(
                        "get_sales_analysis",
                        {
                            "style_id": "1",
                            "from_date": "2026-11-23",
                            "to_date": "2026-11-23",
                        },
                    )
                )
                await asyncio.wait_for(started.wait(), timeout=2)
                assert request_id is not None
                await session.send_notification(
                    ClientNotification(
                        CancelledNotification(
                            params=CancelledNotificationParams(
                                requestId=request_id,
                                reason="synthetic consumer cancelled",
                            )
                        )
                    )
                )
                with pytest.raises(McpError, match="Request cancelled"):
                    await asyncio.wait_for(task, timeout=2)
                await asyncio.wait_for(cancelled.wait(), timeout=2)
                assert analysis_requests == 1
                assert not (
                    await session.call_tool("get_sales_field_directory", {})
                ).isError

    asyncio.run(run())


def test_auth_errors_stop_before_facts_and_explain_source_recovery() -> None:
    async def run() -> None:
        paths: list[str] = []
        status = 200
        analysis_status = 200
        analysis_code = ""

        def handler(request: httpx.Request) -> httpx.Response:
            paths.append(request.url.path)
            if status != 200 and request.url.path == "/api/auth/me":
                return httpx.Response(status)
            if request.url.path.endswith("/analysis") and analysis_status != 200:
                return httpx.Response(
                    analysis_status, json={"error": {"code": analysis_code}}
                )
            return source(request)

        async with (
            httpx.AsyncClient(
                base_url="http://127.0.0.1", transport=httpx.MockTransport(handler)
            ) as http,
            create_connected_server_and_client_session(
                create_server(AnalyticsClient(http, expected_site_id="1"))
            ) as session,
        ):
            assert not (
                await session.call_tool("get_sales_field_directory", {})
            ).isError
            period = {"from_date": "2026-11-23", "to_date": "2026-11-23"}
            for denied_status, code in ((401, "unauthenticated"), (403, "forbidden")):
                status = denied_status
                for name, arguments in (
                    ("get_sales_field_directory", {}),
                    ("list_sales_products", period),
                    ("get_sales_analysis", period | {"style_id": "1"}),
                    (
                        "read_sales_source_fields",
                        period | {"style_id": "1", "report_type": "return_report"},
                    ),
                ):
                    paths.clear()
                    result = await session.call_tool(name, arguments)
                    assert result.isError and result.structuredContent is not None
                    error = result.structuredContent["error"]
                    assert error["code"] == code
                    assert error["retryable"] is False
                    assert error["next_action"] == "stop_source_queries"
                    assert error["source"] == "clsen-sales-analytics"
                    assert paths == ["/api/auth/me"]
                    assert isinstance(result.content[0], TextContent)
                    assert (
                        json.loads(result.content[0].text) == result.structuredContent
                    )
            status = 200
            assert not (
                await session.call_tool("get_sales_field_directory", {})
            ).isError
            for response_status, response_code, action in (
                (409, "analytics_revision_conflict", "restart_read"),
                (422, "analytics_response_too_large", "narrow_selection"),
                (503, "upstream_unavailable", "stop_current_read"),
            ):
                analysis_status, analysis_code = response_status, response_code
                paths.clear()
                result = await session.call_tool(
                    "get_sales_analysis", period | {"style_id": "1"}
                )
                assert result.isError and result.structuredContent is not None
                assert result.structuredContent["error"]["code"] == response_code
                assert result.structuredContent["error"]["next_action"] == action
                assert result.structuredContent["error"]["retryable"] is False
                assert paths == [
                    "/api/auth/me",
                    "/api/dashboard/styles/1/analysis",
                ]

    asyncio.run(run())


@pytest.mark.parametrize(
    "url",
    [
        "http://example.com",
        "https://user:secret@example.com",
        "https://example.com/api",
        "file:///private",
    ],
)
def test_config_refuses_insecure_or_credential_urls(url: str) -> None:
    with pytest.raises(ValueError):
        validate_url(url)


def test_actual_stdio_process_reads_loopback_http_without_business_resources() -> None:
    from tests.unit.analytics.synthetic_sales_server import app as synthetic_app

    synthetic_app.state.auth_status = 200
    synthetic_app.state.request_paths.clear()
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    server = uvicorn.Server(
        uvicorn.Config(
            "tests.unit.analytics.synthetic_sales_server:app",
            host="127.0.0.1",
            port=port,
            log_level="warning",
            access_log=False,
        )
    )
    thread = threading.Thread(target=lambda: server.run(sockets=[sock]), daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    try:
        while not server.started and thread.is_alive() and time.monotonic() < deadline:
            time.sleep(0.02)
        assert server.started

        async def run() -> None:
            synthetic_session = "synthetic-viewer-session-not-real"
            settings = StdioServerParameters(
                command=sys.executable,
                args=["-m", "app.analytics_mcp"],
                cwd=str(Path(__file__).resolve().parents[3]),
                env={
                    "CLSEN_ANALYTICS_API_ORIGIN": f"http://127.0.0.1:{port}",
                    "CLSEN_ANALYTICS_SITE_ID": "1",
                    "CLSEN_ANALYTICS_VIEWER_SESSION": synthetic_session,
                    "CLSEN_ANALYTICS_ALLOWED_SELECTION": json.dumps(
                        {
                            "style_id": "1",
                            "from_date": "2026-11-23",
                            "to_date": "2026-11-29",
                        }
                    ),
                    "PYTHONIOENCODING": "utf-8",
                },
            )
            # The SDK session is constructed from the entered transport streams.
            async with stdio_client(settings) as (read, write):  # noqa: SIM117
                async with ClientSession(
                    read, write, read_timeout_seconds=timedelta(seconds=15)
                ) as session:
                    initialized = await session.initialize()
                    assert initialized.serverInfo.name == "clsen-sales-analytics"
                    assert initialized.instructions is not None
                    assert "2026-11-29" in initialized.instructions
                    assert len((await session.list_tools()).tools) == 9
                    args = {
                        "style_id": "1",
                        "from_date": "2026-11-23",
                        "to_date": "2026-11-23",
                    }
                    for name, params in (
                        ("get_sales_field_directory", {}),
                        (
                            "list_sales_products",
                            {"from_date": "2026-11-23", "to_date": "2026-11-23"},
                        ),
                        ("get_sales_analysis", args),
                        (
                            "read_sales_source_fields",
                            args | {"report_type": "return_report"},
                        ),
                    ):
                        result = await session.call_tool(name, params)
                        assert not result.isError
                        assert result.structuredContent is not None
                        if name == "get_sales_analysis":
                            assert (
                                result.structuredContent["summary"]["values"]["returns"]
                                == 14
                            )
                    assert "api/dashboard/style-ledger" not in (
                        synthetic_app.state.request_paths
                    )
                    synthetic_app.state.request_paths.clear()
                    outside = await session.call_tool(
                        "get_sales_analysis", args | {"style_id": "2"}
                    )
                    assert outside.isError and outside.structuredContent is not None
                    assert outside.structuredContent["error"]["code"] == (
                        "selection_not_allowed"
                    )
                    assert synthetic_app.state.request_paths == []
                    synthetic_app.state.auth_status = 401
                    synthetic_app.state.request_paths.clear()
                    denied = await session.call_tool("get_sales_analysis", args)
                    assert denied.isError and denied.structuredContent is not None
                    assert (
                        denied.structuredContent["error"]["next_action"]
                        == "stop_source_queries"
                    )
                    assert synthetic_app.state.request_paths == ["api/auth/me"]

        asyncio.run(run())
    finally:
        synthetic_app.state.auth_status = 200
        server.should_exit = True
        thread.join(timeout=10)
        sock.close()
        assert not thread.is_alive()


def test_connection_selection_blocks_outside_reads_and_limits_discovery() -> None:
    async def run() -> None:
        paths: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            paths.append(request.url.path)
            return source(request)

        selection = {
            "style_id": "1",
            "from_date": "2026-11-23",
            "to_date": "2026-11-29",
        }
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(handler)
        ) as http:
            server = create_server(
                AnalyticsClient(
                    http,
                    expected_site_id="1",
                    allowed_selection=json.dumps(selection),
                )
            )
            async with create_connected_server_and_client_session(server) as session:
                directory = await session.call_tool("get_sales_field_directory", {})
                assert directory.structuredContent is not None
                assert directory.structuredContent["allowed_selection"] == selection
                period = {"from_date": "2026-11-23", "to_date": "2026-11-23"}
                discovered = await session.call_tool("list_sales_products", period)
                assert not discovered.isError and discovered.structuredContent
                assert [
                    r["style_id"] for r in discovered.structuredContent["items"]
                ] == ["1"]
                assert discovered.structuredContent["total_rows"] == 1
                assert "/api/dashboard/style-ledger" not in paths
                absent = await session.call_tool(
                    "list_sales_products", period | {"search": "OTHER-STYLE"}
                )
                assert not absent.isError and absent.structuredContent
                assert absent.structuredContent["items"] == []
                for name, arguments in (
                    ("list_sales_products", period | {"from_date": "2026-11-22"}),
                    ("list_sales_products", period | {"to_date": "2026-11-30"}),
                    ("get_sales_analysis", period | {"style_id": "2"}),
                    (
                        "read_sales_source_fields",
                        period | {"style_id": "2", "report_type": "return_report"},
                    ),
                    (
                        "get_sales_analysis",
                        period | {"style_id": "1", "to_date": "2026-11-30"},
                    ),
                ):
                    before = len(paths)
                    denied = await session.call_tool(name, arguments)
                    assert denied.isError and denied.structuredContent
                    assert denied.structuredContent["error"]["code"] == (
                        "selection_not_allowed"
                    )
                    assert denied.structuredContent["error"]["next_action"] == (
                        "stop_source_queries"
                    )
                    assert len(paths) == before
                result = await session.call_tool(
                    "get_sales_analysis", period | {"style_id": "1", "sku_id": "11"}
                )
                assert not result.isError and result.structuredContent
                assert result.structuredContent["summary"]["values"]["units"] == 20

    asyncio.run(run())


def test_invalid_connection_selection_fails_closed() -> None:
    async def run() -> None:
        selection = {
            "style_id": "1",
            "from_date": "2026-11-23",
            "to_date": "2026-11-29",
        }
        async with httpx.AsyncClient(base_url="http://127.0.0.1") as http:
            for raw in (
                "",
                "{",
                json.dumps({"style_id": "1"}),
                json.dumps(selection | {"to_date": "2026-11-22"}),
                json.dumps(selection | {"style_id": "0"}),
                json.dumps(selection | {"other_styles": ["2"]}),
            ):
                with pytest.raises(ValidationError):
                    AnalyticsClient(http, expected_site_id="1", allowed_selection=raw)

    asyncio.run(run())


def test_official_brief_tool_and_full_tool_remain_compatible() -> None:
    from app.analytics.report_models import (
        SalesReportBriefResponse,
        SalesReportQualityResponse,
        SalesReportQuery,
        SalesReportResponse,
    )
    from app.analytics.report_projection import brief_report
    from tests.unit.analytics.test_sales_reports import sample_report

    paths: list[str] = []
    revoked = False

    def upstream(request: httpx.Request) -> httpx.Response:
        paths.append(request.url.path)
        if revoked and request.url.path == "/api/auth/me":
            return httpx.Response(401)
        if request.url.path != "/api/dashboard/sales-report":
            return source(request)
        values: dict[str, object] = dict(request.url.params)
        values["sections"] = request.url.params.get_list("sections") or ["summary"]
        query = SalesReportQuery.model_validate(values)
        report = sample_report(query)
        assert report.source_reference is not None
        result: (
            SalesReportBriefResponse | SalesReportQualityResponse | SalesReportResponse
        )
        if query.view == "quality":
            from app.analytics.report_quality import quality_report

            result = quality_report(
                query=query,
                window=report.periods[0].window,
                site_id="1",
                scope_id="1",
                source_reference=report.source_reference,
                snapshot=report.snapshot,
                provenance=report.provenance,
                styles={},
                skus=[],
                by_entity={},
                facts={},
                current_id=report.current_period_id,
                current=report.periods[0].facts,
                members=[],
                site_quality={},
            )
        else:
            result = brief_report(report) if query.view == "brief" else report
        return httpx.Response(200, json=result.model_dump(mode="json"))

    async def run() -> None:
        nonlocal revoked
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(upstream)
        ) as http:
            server = create_server(AnalyticsClient(http, expected_site_id="1"))
            async with create_connected_server_and_client_session(server) as session:
                brief = await session.call_tool(
                    "get_sales_report_brief",
                    {
                        "anchor_date": "2026-11-28",
                        "as_of": "2026-11-29",
                        "sections": ["summary", "reasons"],
                        "expected_source": "b" * 64,
                    },
                )
                assert not brief.isError and brief.structuredContent is not None
                assert (
                    brief.structuredContent["schema_version"] == "clsen-sales-brief-v1"
                )
                assert brief.structuredContent["entities"] == []
                assert paths == ["/api/auth/me", "/api/dashboard/sales-report"]
                quality = await session.call_tool(
                    "get_sales_report",
                    {
                        "anchor_date": "2026-11-28",
                        "view": "quality",
                        "quality_filter": "unmapped",
                    },
                )
                assert not quality.isError and quality.structuredContent is not None
                assert (
                    quality.structuredContent["schema_version"]
                    == "clsen-sales-report-quality-v1"
                )
                assert quality.structuredContent["counts"]["unmapped_skus"] == 0
                stale = await session.call_tool(
                    "get_sales_report_brief",
                    {"anchor_date": "2026-11-28", "expected_source": "c" * 64},
                )
                assert stale.isError
                full = await session.call_tool(
                    "get_sales_report", {"anchor_date": "2026-11-28"}
                )
                assert not full.isError and full.structuredContent is not None
                assert (
                    full.structuredContent["schema_version"] == "clsen-sales-report-v1"
                )
                no_modes = await session.call_tool(
                    "get_sales_report",
                    {
                        "anchor_date": "2026-11-28",
                        "comparison_modes": [],
                        "comparison_dates": [],
                    },
                )
                assert not no_modes.isError and no_modes.structuredContent is not None
                assert no_modes.structuredContent["query"]["comparison"] == "none"
                with pytest.raises(ReadError, match="scope_mismatch"):
                    await AnalyticsClient(http, expected_site_id="2").report(
                        {"anchor_date": "2026-11-28", "view": "brief"}
                    )
                revoked = True
                paths.clear()
                denied = await session.call_tool(
                    "get_sales_report_brief", {"anchor_date": "2026-11-28"}
                )
                assert denied.isError and paths == ["/api/auth/me"]

    asyncio.run(run())


def _ranking_page(request: httpx.Request) -> dict[str, object]:
    from app.analytics.analysis_models import ReturnReason
    from app.analytics.report_models import (
        ReportRankingItem,
        SalesReportQuery,
        SalesReportRankingResponse,
    )
    from tests.unit.analytics.test_sales_reports import sample_report

    values: dict[str, object] = dict(request.url.params)
    values["sections"] = request.url.params.get_list("sections") or ["summary"]
    query = SalesReportQuery.model_validate(values)
    report = sample_report(query)
    period = next(
        p for p in report.periods if p.window.period_id == report.current_period_id
    )
    amount = (
        3
        if query.page == 1
        and (query.ranking_by == "returns" or query.reason_code is None)
        else 0
    )
    return SalesReportRankingResponse(
        site_id="1",
        report_source_scope_id="1",
        source_reference="b" * 64,
        snapshot="c" * 64,
        window=period.window,
        ranking_by=query.ranking_by,
        reason_code=query.reason_code,
        items=[
            ReportRankingItem(
                entity_id=f"style:{query.page}",
                style_id=str(query.page),
                style_code=f"DEMO-{query.page}",
                sku_id=None,
                standard_color=None,
                standard_size=None,
                quantity=amount,
                total_returns=3 if query.page == 1 else 0,
                is_partial=query.page == 1,
                return_reasons=[
                    ReturnReason(
                        code=None,
                        label="未说明原因",
                        label_status="missing",
                        quantity=3,
                        share_of_observed_returns="1",
                    )
                ]
                if query.page == 1
                else [],
            )
        ],
        page=query.page,
        page_size=query.page_size,
        total_items=2,
        excluded_count=1,
        has_more=query.page == 1,
        next_page=2 if query.page == 1 else None,
    ).model_dump(mode="json")


@pytest.mark.parametrize("ranking_by", ["returns", "units"])
def test_official_ranking_pages_preserve_quantities_quality_and_authorization(
    ranking_by: str,
) -> None:
    paths: list[str] = []
    revoked = False

    def upstream(request: httpx.Request) -> httpx.Response:
        paths.append(request.url.path)
        if request.url.path == "/api/auth/me":
            return httpx.Response(401) if revoked else source(request)
        assert request.url.path == "/api/dashboard/sales-report"
        return httpx.Response(200, json=_ranking_page(request))

    async def run() -> None:
        nonlocal revoked
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(upstream)
        ) as http:
            server = create_server(AnalyticsClient(http, expected_site_id="1"))
            async with create_connected_server_and_client_session(server) as session:
                assert len((await session.list_tools()).tools) == 9
                arguments = {
                    "anchor_date": "2026-11-28",
                    "view": "ranking",
                    "ranking_by": ranking_by,
                    "page_size": 1,
                    "expected_source": "b" * 64,
                }
                first = await session.call_tool("get_sales_report", arguments)
                assert not first.isError and first.structuredContent is not None
                assert (
                    first.structuredContent["schema_version"]
                    == "clsen-sales-report-ranking-v1"
                )
                assert first.structuredContent["items"][0]["quantity"] == 3
                assert first.structuredContent["items"][0]["is_partial"]
                assert isinstance(first.content[0], TextContent)
                assert json.loads(first.content[0].text) == first.structuredContent
                assert paths == ["/api/auth/me", "/api/dashboard/sales-report"]
                paths.clear()
                missing = await session.call_tool(
                    "get_sales_report", arguments | {"page": 2}
                )
                assert missing.isError and paths == []
                second = await session.call_tool(
                    "get_sales_report",
                    arguments
                    | {
                        "page": 2,
                        "expected_snapshot": first.structuredContent["snapshot"],
                    },
                )
                assert not second.isError and second.structuredContent is not None
                assert second.structuredContent["items"][0]["quantity"] == 0
                assert not second.structuredContent["items"][0]["is_partial"]
                assert not second.structuredContent["has_more"]
                assert second.structuredContent["excluded_count"] == 1
                paths.clear()
                revoked = True
                denied = await session.call_tool("get_sales_report", arguments)
                assert denied.isError and paths == ["/api/auth/me"]

    asyncio.run(run())


@pytest.mark.parametrize("reason_code", [None, "", "QUALITY_UNACCEPTABLE"])
def test_ranking_client_preserves_raw_reason_selection(reason_code: str | None) -> None:
    async def run() -> None:
        def upstream(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/api/auth/me":
                return source(request)
            return httpx.Response(200, json=_ranking_page(request))

        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(upstream)
        ) as http:
            result = await AnalyticsClient(http, expected_site_id="1").report(
                {
                    "anchor_date": "2026-11-28",
                    "view": "ranking",
                    "ranking_by": "reason",
                    "reason_code": reason_code,
                    "page_size": 1,
                }
            )
            assert result["reason_code"] == reason_code
            assert result["ranking_by"] == "reason"

    asyncio.run(run())


@pytest.mark.parametrize(
    ("field", "wrong", "code"),
    [
        ("site_id", "2", "scope_mismatch"),
        ("source_reference", "d" * 64, "analytics_revision_conflict"),
        ("snapshot", "d" * 64, "analytics_revision_conflict"),
        ("ranking_by", "reason", "upstream_invalid_response"),
        ("reason_code", "", "upstream_invalid_response"),
        ("page", 2, "upstream_invalid_response"),
        ("page_size", 2, "upstream_invalid_response"),
    ],
)
def test_ranking_client_rejects_another_scope_or_selection(
    field: str, wrong: object, code: str
) -> None:
    async def run() -> None:
        def upstream(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/api/auth/me":
                return source(request)
            return httpx.Response(200, json=_ranking_page(request) | {field: wrong})

        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(upstream)
        ) as http:
            with pytest.raises(ReadError, match=code):
                await AnalyticsClient(http, expected_site_id="1").report(
                    {
                        "anchor_date": "2026-11-28",
                        "view": "ranking",
                        "page_size": 1,
                        "expected_source": "b" * 64,
                        "expected_snapshot": "c" * 64,
                    }
                )

    asyncio.run(run())


def test_consumption_notes_are_discoverable_without_repeating_them_on_every_page() -> (
    None
):
    async def run() -> None:
        async with (
            httpx.AsyncClient(
                base_url="http://127.0.0.1", transport=httpx.MockTransport(source)
            ) as http,
            create_connected_server_and_client_session(
                create_server(AnalyticsClient(http, expected_site_id="1"))
            ) as session,
        ):
            initialized = await session.initialize()
            assert (
                initialized.instructions is not None
                and CONSUMPTION_VERSION in initialized.instructions
            )
            first = await session.call_tool(
                "get_sales_field_directory", {"page_size": 2}
            )
            assert not first.isError and first.structuredContent is not None
            body = first.structuredContent
            assert body["consumption_contract"] == CONSUMPTION_CONTRACT
            assert body["consumption_contract"]["facts_included"] is False
            assert body["consumption_contract_version"] == CONSUMPTION_VERSION
            second = await session.call_tool(
                "get_sales_field_directory",
                {"page_size": 2, "page": 2, "expected_snapshot": body["snapshot"]},
            )
            assert not second.isError and second.structuredContent is not None
            assert "consumption_contract" not in second.structuredContent
            assert (
                second.structuredContent["consumption_contract_version"]
                == CONSUMPTION_VERSION
            )
            assert second.structuredContent["snapshot"] == body["snapshot"]
            assert (
                second.structuredContent["total_fields"]
                == body["total_fields"]
                == len(field_directory()["fields"])
            )
            assert not (
                {(r["report_type"], r["key"]) for r in body["fields"]}
                & {
                    (r["report_type"], r["key"])
                    for r in second.structuredContent["fields"]
                }
            )

    asyncio.run(run())


def test_directory_cursor_binds_the_consumption_notes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import app.analytics_mcp.client as module

    async def run() -> None:
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1", transport=httpx.MockTransport(source)
        ) as http:
            client = AnalyticsClient(http, expected_site_id="1")
            first = await client.fields({"page_size": 2})
            monkeypatch.setattr(
                module,
                "CONSUMPTION_CONTRACT",
                CONSUMPTION_CONTRACT | {"answer_rules": ["changed definition"]},
            )
            with pytest.raises(ReadError, match="analytics_revision_conflict"):
                await client.fields(
                    {"page_size": 2, "page": 2, "expected_snapshot": first["snapshot"]}
                )

    asyncio.run(run())


@pytest.mark.parametrize("view", ["sources", "calendar"])
def test_report_projections_keep_and_verify_source_reference(view: str) -> None:
    from tests.unit.analytics.test_sales_reports import sample_report

    calls: list[str] = []
    response_mode = "valid"
    revoked = False
    report = sample_report()
    reference = report.source_reference
    assert reference is not None

    def upstream(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if revoked and request.url.path == "/api/auth/me":
            return httpx.Response(401)
        if request.url.path != "/api/dashboard/sales-report":
            return source(request)
        assert request.url.params["expected_source"] == reference
        payload: dict[str, object] = {
            "site_id": report.site_id,
            "report_source_scope_id": report.report_source_scope_id,
            "snapshot": report.snapshot,
            "provenance": report.provenance.model_dump(mode="json"),
        }
        if view == "sources":
            payload |= {
                "items": [],
                "page": 1,
                "page_size": 50,
                "total_items": 0,
                "has_more": False,
                "next_page": None,
            }
        else:
            payload |= {
                "reporting_timezone": report.reporting_timezone,
                "as_of": report.as_of.isoformat(),
                "window": report.periods[0].window.model_dump(mode="json"),
                "days": [],
            }
        if response_mode != "missing":
            payload["source_reference"] = (
                reference if response_mode == "valid" else "c" * 64
            )
        return httpx.Response(200, json=payload)

    async def run() -> None:
        nonlocal response_mode, revoked
        async with httpx.AsyncClient(
            base_url="http://synthetic.test", transport=httpx.MockTransport(upstream)
        ) as http:
            server = create_server(AnalyticsClient(http, expected_site_id="1"))
            async with create_connected_server_and_client_session(server) as session:
                arguments = {
                    "anchor_date": "2026-11-28",
                    "as_of": "2026-11-29",
                    "view": view,
                    "expected_source": reference,
                }
                result = await session.call_tool("get_sales_report", arguments)
                assert not result.isError, result
                assert result.structuredContent is not None
                assert result.structuredContent["source_reference"] == reference
                for mode, error in (
                    ("mismatch", "analytics_revision_conflict"),
                    ("missing", "upstream_invalid_response"),
                ):
                    response_mode = mode
                    rejected = await session.call_tool("get_sales_report", arguments)
                    assert rejected.isError and rejected.structuredContent is not None
                    assert rejected.structuredContent["error"]["code"] == error
                revoked = True
                calls.clear()
                denied = await session.call_tool("get_sales_report", arguments)
                assert denied.isError and denied.structuredContent is not None
                assert denied.structuredContent["error"]["code"] == "unauthenticated"
                assert calls == ["/api/auth/me"]

    asyncio.run(run())


def test_store_selection_binds_sdk_budget_snapshot_and_concurrent_headers() -> None:
    seen: list[tuple[str, str]] = []

    async def scoped(request: httpx.Request) -> httpx.Response:
        store = request.headers.get("X-Store-Id", "10")
        seen.append((request.url.path, store))
        await asyncio.sleep(0)
        if store not in {"10", "20"}:
            return httpx.Response(403, json={"error": {"code": "forbidden"}})
        if request.url.path == "/api/auth/me":
            return httpx.Response(
                200,
                json={
                    "id": 1,
                    "roles": ["viewer"],
                    "store_id": int(store),
                    "report_source_scope_id": int(store) + 100,
                    "credential_store_ids": [10, 20],
                    "authorization_binding": "synthetic-grant:" + store,
                },
            )
        return source(request)

    async def run() -> None:
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(scoped), base_url="http://synthetic"
        ) as http:
            client = AnalyticsClient(http, expected_site_id="1")
            both = await asyncio.gather(
                client.for_store("10").fields(), client.for_store("20").fields()
            )
            assert [value["access_context"]["store_id"] for value in both] == [10, 20]
            assert both[0]["snapshot"] != both[1]["snapshot"]
            assert client.store_id is None
            async with create_connected_server_and_client_session(
                create_server(client)
            ) as session:
                tools = (await session.list_tools()).tools
                assert len(tools) == 9
                assert all(
                    "store_id" in tool.inputSchema["properties"] for tool in tools
                )
                args = {
                    "style_id": "1",
                    "from_date": "2026-11-23",
                    "to_date": "2026-11-23",
                }
                first = await session.call_tool(
                    "get_sales_analysis",
                    args | {"store_id": "10", "start_read_budget": True},
                )
                assert not first.isError
                assert first.structuredContent is not None
                reference = first.structuredContent["read_budget"]["reference"]
                switched = await session.call_tool(
                    "get_sales_analysis",
                    args | {"store_id": "20", "read_budget_reference": reference},
                )
                assert switched.isError
                assert switched.structuredContent is not None
                assert switched.structuredContent["error"]["code"] == "scope_mismatch"
                fields = await session.call_tool(
                    "get_sales_field_directory", {"store_id": "10"}
                )
                assert fields.structuredContent is not None
                changed = await session.call_tool(
                    "get_sales_field_directory",
                    {
                        "store_id": "20",
                        "expected_snapshot": fields.structuredContent["snapshot"],
                    },
                )
                assert changed.isError
                denied = await session.call_tool(
                    "get_sales_field_directory", {"store_id": "30"}
                )
                assert denied.isError
                assert denied.structuredContent is not None
                assert (
                    denied.structuredContent["error"]["next_action"]
                    == "stop_source_queries"
                )
        assert {store for _, store in seen} == {"10", "20", "30"}

    asyncio.run(run())
