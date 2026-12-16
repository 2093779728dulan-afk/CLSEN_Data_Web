"""Real account grants and official HTTP SDK on task-owned synthetic MySQL."""

import asyncio
import hashlib
import json
import os
import subprocess
import time
from pathlib import Path
from typing import Any, cast

import httpx
import pytest
import sqlalchemy as sa
from app.analytics_mcp.http import create_http_app
from fastapi.testclient import TestClient
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from tests.integration.test_authentication_api import _create_user, _login
from tests.integration.test_style_analytics import (
    REPORT_DATE,
    ApprovedStyleAnalyticsCase,
    _dataset_case,
    _publication_case,
    catalog_approval_case_fixture,
    style_analytics_case_fixture,
)
from tests.integration.test_style_analytics_api import style_api_client_fixture

__all__ = (
    "_dataset_case",
    "_publication_case",
    "catalog_approval_case_fixture",
    "style_analytics_case_fixture",
    "style_api_client_fixture",
)
pytestmark = pytest.mark.mysql


def test_busy_mcp_keeps_web_and_background_database_access(
    style_api_client: TestClient,
    style_analytics_case: ApprovedStyleAnalyticsCase,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from threading import BoundedSemaphore, Event

    import anyio
    import app.analytics.read_budget as budgets

    client = style_api_client
    monkeypatch.setenv("CLSEN_ANALYTICS_MCP_PUBLIC_URL", "http://127.0.0.1:24390/mcp")
    secret = _activate(client)
    gate = BoundedSemaphore(2)
    gate.acquire()
    gate.acquire()
    queued = Event()
    acquire = gate.acquire

    def observed_acquire(*args: Any, **kwargs: Any) -> bool:
        queued.set()
        return acquire(*args, **kwargs)

    monkeypatch.setattr(gate, "acquire", observed_acquire)
    monkeypatch.setattr(budgets, "configured_read_budget", lambda prefix="APP": gate)

    async def run() -> None:
        app = create_http_app(style_analytics_case.engine, site_id=1)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                headers={"Authorization": "Bearer " + secret["access_token"]},
            ) as http,
            streamable_http_client("http://127.0.0.1:24390/mcp", http_client=http) as (
                rx,
                tx,
                _,
            ),
            ClientSession(rx, tx) as session,
        ):
            await session.initialize()
            task = asyncio.create_task(
                session.call_tool(
                    "get_sales_report_brief",
                    {
                        "anchor_date": REPORT_DATE.isoformat(),
                        "as_of": REPORT_DATE.isoformat(),
                    },
                )
            )
            assert await anyio.to_thread.run_sync(lambda: queued.wait(3))

            def web_and_worker() -> None:
                assert client.get("/api/auth/me").status_code == 200
                with style_analytics_case.engine.connect() as connection:
                    assert connection.scalar(sa.text("SELECT 1")) == 1
                grant = secret["grant"]
                updated = client.patch(
                    f"/api/analytics-access/grants/{grant['grant_id']}/expiry",
                    json={"days": 14, "expected_version": grant["version"]},
                    headers=_csrf(client),
                )
                assert updated.status_code == 200

            await anyio.to_thread.run_sync(web_and_worker)
            result = await task
            assert result.isError and result.structuredContent is not None
            assert result.structuredContent["error"]["code"] == "upstream_unavailable"
            gate.release()
            gate.release()
            recovered = await session.call_tool(
                "get_sales_report_brief",
                {
                    "anchor_date": REPORT_DATE.isoformat(),
                    "as_of": REPORT_DATE.isoformat(),
                },
            )
            assert not recovered.isError

    asyncio.run(run())


def test_reconciliation_category_read_releases_auth_connection(
    style_api_client: TestClient,
    style_analytics_case: ApprovedStyleAnalyticsCase,
) -> None:
    from time import perf_counter

    assert style_analytics_case.engine.pool.size() == 1  # type: ignore[attr-defined]
    began = perf_counter()
    result = style_api_client.get("/api/catalog/categories")
    assert result.status_code == 200, result.text
    assert "categories" in result.json()
    # A held authentication connection previously caused a 30s pool timeout.
    assert perf_counter() - began < 5
    assert style_api_client.get("/api/auth/me").status_code == 200


def _csrf(client: TestClient) -> dict[str, str]:
    return {"X-CSRF-Token": str(client.cookies.get("clsen_csrf"))}


def _activate(client: TestClient) -> dict[str, Any]:
    response = client.post(
        "/api/analytics-access/grants", json={"days": 7}, headers=_csrf(client)
    )
    assert response.status_code == 201
    grant = response.json()
    response = client.post(
        f"/api/analytics-access/grants/{grant['grant_id']}/activate",
        json={"expected_version": grant["version"]},
        headers=_csrf(client),
    )
    assert response.status_code == 200
    return cast(dict[str, Any], response.json())


def test_grants_account_bound_cas_expiry_rotation_and_no_secret_storage(
    style_api_client: TestClient,
    style_analytics_case: ApprovedStyleAnalyticsCase,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = style_api_client
    monkeypatch.setenv("CLSEN_ANALYTICS_MCP_PUBLIC_URL", "http://127.0.0.1:24390/mcp")
    assert client.get("/api/analytics-access").status_code == 200
    assert client.post("/api/analytics-access/grants", json={}).status_code == 403
    secret = _activate(client)
    grant, token = secret["grant"], secret["access_token"]
    state = client.get("/api/analytics-access")
    assert state.headers["cache-control"] == "no-store"
    assert "access_token" not in state.text and token not in state.text
    with style_analytics_case.engine.connect() as connection:
        digest = connection.execute(
            sa.text("SELECT token_sha256 FROM analytics_mcp_grants WHERE grant_id=:id"),
            {"id": grant["grant_id"]},
        ).scalar_one()
        assert bytes(digest) == hashlib.sha256(token.encode()).digest()
    path = f"/api/analytics-access/grants/{grant['grant_id']}"
    assert (
        client.post(
            path + "/rotate", json={"expected_version": 1}, headers=_csrf(client)
        ).status_code
        == 409
    )
    renewed = client.patch(
        path + "/expiry",
        json={"expected_version": grant["version"], "days": 30},
        headers=_csrf(client),
    )
    assert renewed.status_code == 200
    rotated = client.post(
        path + "/rotate",
        json={"expected_version": renewed.json()["version"]},
        headers=_csrf(client),
    )
    assert rotated.status_code == 200
    assert rotated.json()["access_token"] != token
    old = next(
        g
        for g in client.get("/api/analytics-access").json()["grants"]
        if g["grant_id"] == grant["grant_id"]
    )
    assert old["state"] == "revoked"
    assert client.get("/api/analytics-access?all_members=true").status_code == 403
    _, other = _create_user(
        style_analytics_case.engine,
        role="viewer",
        password="synthetic mcp test account",
    )
    _login(client, username=other, password="synthetic mcp test account")
    current = rotated.json()["grant"]
    assert (
        client.post(
            f"/api/analytics-access/grants/{current['grant_id']}/rotate",
            json={"expected_version": current["version"]},
            headers=_csrf(client),
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/analytics-access/grants",
            json={"user_id": current["user_id"]},
            headers=_csrf(client),
        ).status_code
        == 403
    )
    client.cookies.clear()
    assert (
        client.get(
            "/api/analytics-access", headers={"Authorization": "Bearer " + token}
        ).status_code
        == 401
    )


def test_official_http_mcp_reads_with_real_grant_and_stops_after_revoke(
    style_api_client: TestClient,
    style_analytics_case: ApprovedStyleAnalyticsCase,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Any,
) -> None:
    client = style_api_client
    monkeypatch.setenv("CLSEN_ANALYTICS_MCP_PUBLIC_URL", "http://127.0.0.1:24390/mcp")
    monkeypatch.setenv(
        "CLSEN_ANALYTICS_MCP_ACTIVITY_DB", str(tmp_path / "activity.sqlite")
    )
    secret = _activate(client)  # Existing data_manager, not just a dedicated viewer.
    grant, token = secret["grant"], secret["access_token"]
    ledger = client.get(
        "/api/dashboard/style-ledger",
        params={"from": REPORT_DATE.isoformat(), "to": REPORT_DATE.isoformat()},
    ).json()
    style_id = ledger["rows"][0]["style_id"]

    async def run() -> None:
        app = create_http_app(style_analytics_case.engine, site_id=1)
        async with app.router.lifespan_context(app):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(
                transport=transport, headers={"Authorization": "Bearer " + token}
            ) as http:
                async with (
                    streamable_http_client(
                        "http://127.0.0.1:24390/mcp", http_client=http
                    ) as (read, write, _),
                    ClientSession(read, write) as session,
                ):
                    await session.initialize()
                    result = await session.call_tool(
                        "get_sales_analysis",
                        {
                            "style_id": style_id,
                            "from_date": REPORT_DATE.isoformat(),
                            "to_date": REPORT_DATE.isoformat(),
                            "return_basis": "report_date",
                        },
                    )
                    assert not result.isError and result.structuredContent is not None
                    assert result.structuredContent["summary"]["values"].keys() == {
                        "units",
                        "returns",
                    }
                    budgeted = await session.call_tool(
                        "get_sales_analysis",
                        {
                            "style_id": style_id,
                            "from_date": REPORT_DATE.isoformat(),
                            "to_date": REPORT_DATE.isoformat(),
                            "return_basis": "report_date",
                            "start_read_budget": True,
                        },
                    )
                    assert not budgeted.isError and budgeted.meta is not None
                    read_reference = budgeted.meta["read_budget"]["reference"]
                    paged = await session.call_tool(
                        "get_sales_analysis",
                        {
                            "style_id": style_id,
                            "from_date": REPORT_DATE.isoformat(),
                            "to_date": REPORT_DATE.isoformat(),
                            "return_basis": "report_date",
                            "result_view": "breakdown",
                            "dimension": "sku",
                            "breakdown_page": 1,
                            "breakdown_page_size": 1,
                            "read_budget_reference": read_reference,
                        },
                    )
                    assert not paged.isError and paged.structuredContent is not None
                    assert (
                        paged.structuredContent["schema_version"]
                        == "clsen-sales-breakdown-page-v1"
                    )
                    assert paged.meta is not None
                    assert paged.meta["read_budget"]["calls_used"] == 2
                    if paged.structuredContent["has_more"]:
                        second = await session.call_tool(
                            "get_sales_analysis",
                            {
                                "style_id": style_id,
                                "from_date": REPORT_DATE.isoformat(),
                                "to_date": REPORT_DATE.isoformat(),
                                "return_basis": "report_date",
                                "result_view": "breakdown",
                                "dimension": "sku",
                                "breakdown_page": 2,
                                "breakdown_page_size": 1,
                                "expected_snapshot": paged.structuredContent[
                                    "snapshot"
                                ],
                                "read_budget_reference": read_reference,
                            },
                        )
                        assert (
                            not second.isError
                            and second.meta is not None
                            and second.meta["read_budget"]["calls_used"] == 3
                        )
                    assert "periods" not in result.structuredContent
                    note_args = {
                        "from_date": REPORT_DATE.isoformat(),
                        "to_date": REPORT_DATE.isoformat(),
                        "return_basis": "report_date",
                    }
                    note_summary = await session.call_tool(
                        "read_sales_return_comments", note_args
                    )
                    assert not note_summary.isError, note_summary
                    assert note_summary.structuredContent is not None
                    api_notes = client.get(
                        "/api/dashboard/return-comments", params=note_args
                    )
                    assert api_notes.status_code == 200, api_notes.text
                    assert (
                        note_summary.structuredContent["summary"]
                        == api_notes.json()["summary"]
                    )
                    assert not note_summary.structuredContent["items"]
                    note_read = note_args | {
                        "read_reference": note_summary.structuredContent[
                            "read_reference"
                        ],
                        "expected_snapshot": note_summary.structuredContent["snapshot"],
                        "view": "previews",
                    }
                    note_previews = await session.call_tool(
                        "read_sales_return_comments", note_read
                    )
                    assert not note_previews.isError, note_previews
                    assert note_previews.structuredContent is not None
                    # The official HTTP transport is stateless; its budget must
                    # survive separate requests, even repeated invalid details.
                    note_id = (
                        note_previews.structuredContent["items"]
                        or [{"source_key_id": "9999999"}]
                    )[0]["source_key_id"]
                    for _ in range(5):
                        detail_read = await session.call_tool(
                            "read_sales_return_comments",
                            note_read | {"view": "detail", "source_key_id": note_id},
                        )
                        if detail_read.isError:
                            assert detail_read.structuredContent is not None
                            assert (
                                detail_read.structuredContent["error"]["code"]
                                == "not_found"
                            )
                    exhausted = await session.call_tool(
                        "read_sales_return_comments",
                        note_read | {"view": "detail", "source_key_id": note_id},
                    )
                    assert exhausted.isError and exhausted.structuredContent is not None
                    assert (
                        exhausted.structuredContent["error"]["code"]
                        == "comment_read_budget_exhausted"
                    )
                    report = await session.call_tool(
                        "get_sales_report",
                        {
                            "anchor_date": REPORT_DATE.isoformat(),
                            "as_of": REPORT_DATE.isoformat(),
                            "trend_periods": 2,
                            "return_basis": "report_date",
                        },
                    )
                    assert not report.isError, report
                    assert report.structuredContent is not None
                    reference = report.structuredContent["source_reference"]
                    assert "return_sales_ratio" not in report.structuredContent
                    ratio_args = {
                        "anchor_date": REPORT_DATE.isoformat(),
                        "as_of": REPORT_DATE.isoformat(),
                        "trend_periods": 2,
                        "return_basis": "report_date",
                        "include_return_sales_ratio": True,
                        "expected_source": reference,
                    }
                    ratio_report = await session.call_tool(
                        "get_sales_report", ratio_args
                    )
                    assert not ratio_report.isError, ratio_report
                    assert ratio_report.structuredContent is not None
                    ratio_body = ratio_report.structuredContent
                    api_ratio = client.get(
                        "/api/dashboard/sales-report", params=ratio_args
                    )
                    assert api_ratio.status_code == 200, api_ratio.text
                    assert (
                        ratio_body["return_sales_ratio"]
                        == api_ratio.json()["return_sales_ratio"]
                    )
                    assert [
                        e["return_sales_ratio"] for e in ratio_body["entities"]
                    ] == [e["return_sales_ratio"] for e in api_ratio.json()["entities"]]
                    assert ratio_body["source_reference"] == reference
                    ratio_brief = await session.call_tool(
                        "get_sales_report_brief", ratio_args | {"sections": ["summary"]}
                    )
                    assert not ratio_brief.isError, ratio_brief
                    assert ratio_brief.structuredContent is not None
                    assert (
                        ratio_brief.structuredContent["return_sales_ratio"]
                        == ratio_body["return_sales_ratio"]
                    )
                    for view in ("sources", "calendar"):
                        selection = {
                            "anchor_date": REPORT_DATE.isoformat(),
                            "as_of": REPORT_DATE.isoformat(),
                            "trend_periods": 2,
                            "return_basis": "report_date",
                            "view": view,
                            "expected_source": reference,
                            "page_size": 1,
                        }
                        projected = await session.call_tool(
                            "get_sales_report", selection
                        )
                        assert not projected.isError, projected
                        body = projected.structuredContent
                        assert body is not None
                        assert body["source_reference"] == reference
                        if view == "sources" and body["has_more"]:
                            second = await session.call_tool(
                                "get_sales_report",
                                selection
                                | {
                                    "page": 2,
                                    "expected_snapshot": body["snapshot"],
                                },
                            )
                            assert not second.isError, second
                            assert second.structuredContent is not None
                            assert (
                                second.structuredContent["source_reference"]
                                == reference
                            )
                            assert (
                                second.structuredContent["snapshot"] == body["snapshot"]
                            )
                        if view == "calendar":
                            current = next(
                                p
                                for p in report.structuredContent["periods"]
                                if p["window"]["period_id"]
                                == report.structuredContent["current_period_id"]
                            )
                            for metric in ("units", "returns"):
                                assert sum(
                                    d["values"][metric] or 0 for d in body["days"]
                                ) == (current["facts"]["values"][metric] or 0)
                        stale = await session.call_tool(
                            "get_sales_report",
                            selection | {"expected_source": "0" * 64},
                        )
                        assert stale.isError and stale.structuredContent is not None
                        assert (
                            stale.structuredContent["error"]["code"]
                            == "analytics_revision_conflict"
                        )
                    availability = await session.call_tool(
                        "get_sales_availability",
                        {
                            "from_date": REPORT_DATE.isoformat(),
                            "to_date": REPORT_DATE.isoformat(),
                        },
                    )
                    assert not availability.isError, availability
                    identity = await session.call_tool(
                        "get_sales_identity_links", {"style_id": style_id}
                    )
                    assert not identity.isError, identity
                    activity = client.get("/api/analytics-access").json()["activity"]
                    assert activity["state"] == "available"
                    assert {entry["tool"] for entry in activity["items"]} >= {
                        "get_sales_report",
                        "get_sales_identity_links",
                    }
                    assert token not in str(activity)
                    from tests.integration.analytics_load_support import run_mixed_load

                    await run_mixed_load(
                        session,
                        client,
                        style_id,
                        REPORT_DATE.isoformat(),
                        style_analytics_case.engine,
                    )
                    revoke = client.post(
                        f"/api/analytics-access/grants/{grant['grant_id']}/revoke",
                        json={"expected_version": grant["version"]},
                        headers=_csrf(client),
                    )
                    assert revoke.status_code == 200
                    refused = await http.post(
                        "http://127.0.0.1:24390/mcp",
                        json={"jsonrpc": "2.0", "id": 3, "method": "tools/list"},
                    )
                    assert refused.status_code == 401
                outside = await http.post(
                    "http://127.0.0.1:24390/api/admin/users", json={}
                )
                assert outside.status_code == 404

    asyncio.run(run())


def test_identity_confirmation_permissions_versions_and_revoke(
    style_api_client: TestClient,
    style_analytics_case: ApprovedStyleAnalyticsCase,
) -> None:
    from datetime import UTC, datetime

    client = style_api_client
    with style_analytics_case.engine.connect() as connection:
        member = (
            connection.execute(
                sa.text(
                    "SELECT style_id,sku_id FROM product_catalog_sku_memb"
                    "ers WHERE catalog_version_id=:catalog ORDER BY sku_i"
                    "d LIMIT 1"
                ),
                {"catalog": style_analytics_case.catalog_version_id},
            )
            .mappings()
            .one()
        )
    path = "/api/dashboard/sales-identity-links"
    query = {"style_id": str(member["style_id"])}
    first = client.get(path, params=query)
    assert first.status_code == 200, first.text
    row = first.json()["items"][0]
    assert row["state"] == "unconfirmed"
    body = {
        "sku_id": row["sku_id"],
        "expected_revision": 0,
        "expected_catalog_version_id": first.json()["catalog_version_id"],
        "knowledge_base_id": "synthetic-knowledge",
        "parent_sku": "DEMO-001",
        "seller_sku": "DEMO-001-BLK-M",
        "knowledge_revision": "r1",
        "knowledge_color": "Black",
        "knowledge_size": "Medium",
        "observed_at": datetime.now(UTC).isoformat(),
        "evidence": "Explicit synthetic identity match from two independent tools",
        "independently_verified": True,
    }
    assert client.post(path, json=body).status_code == 403
    assert (
        client.post(
            path, json=body | {"sku_id": "9999999"}, headers=_csrf(client)
        ).status_code
        == 404
    )
    try:
        saved = client.post(path, json=body, headers=_csrf(client))
        assert saved.status_code == 200, saved.text
        assert client.post(path, json=body, headers=_csrf(client)).status_code == 409
        current = client.get(path, params=query)
        assert current.json()["items"][0]["state"] == "confirmed"
        assert not current.json()["items"][0]["knowledge_current_revision_verified"]
        changed = client.get(path, params=query | {"current_knowledge_revision": "r2"})
        assert changed.json()["items"][0]["state"] == "knowledge_revision_changed"
        assert (
            client.get(
                path, params=query | {"expected_snapshot": first.json()["snapshot"]}
            ).status_code
            == 409
        )
        revoked = client.post(
            path,
            json=body | {"state": "revoked", "expected_revision": 1},
            headers=_csrf(client),
        )
        assert revoked.status_code == 200, revoked.text
        assert client.get(path, params=query).json()["items"][0]["state"] == "revoked"
        _, other = _create_user(
            style_analytics_case.engine,
            role="viewer",
            password="synthetic identity viewer password",
        )
        _login(client, username=other, password="synthetic identity viewer password")
        assert client.get(path, params=query).status_code == 200
        assert not client.get(path, params=query).json()["can_confirm"]
        assert (
            client.post(
                path, json=body | {"expected_revision": 2}, headers=_csrf(client)
            ).status_code
            == 403
        )
    finally:
        # Explicit task-owned fixture cleanup uses the migration role, never runtime.
        dataset_case = style_analytics_case.publication_case.dataset_case
        migration_engine = dataset_case.migration_engine
        with migration_engine.begin() as connection:
            connection.execute(
                sa.text("DELETE FROM analytics_knowledge_links WHERE site_id=1")
            )


def test_mcp_account_isolation_and_security_changes(
    style_api_client: TestClient,
    style_analytics_case: ApprovedStyleAnalyticsCase,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    client, engine = style_api_client, style_analytics_case.engine
    monkeypatch.setenv("CLSEN_ANALYTICS_MCP_PUBLIC_URL", "http://127.0.0.1:24390/mcp")
    monkeypatch.setenv(
        "CLSEN_ANALYTICS_MCP_ACTIVITY_DB", str(tmp_path / "activity.sqlite")
    )
    manager = _activate(client)
    members = []
    for _ in range(2):
        user_id, username = _create_user(
            engine, role="viewer", password="synthetic member password"
        )
        client.cookies.clear()
        _login(client, username=username, password="synthetic member password")
        secret = _activate(client)
        members.append((user_id, username, secret))
        state = client.get("/api/analytics-access").json()
        assert {g["user_id"] for g in state["grants"]} == {user_id}
    first, second = members
    assert (
        client.post(
            f"/api/analytics-access/grants/{first[2]['grant']['grant_id']}/revoke",
            json={"expected_version": first[2]["grant"]["version"]},
            headers=_csrf(client),
        ).status_code
        == 403
    )

    async def run() -> None:
        app = create_http_app(engine, site_id=1)
        wrong_site = create_http_app(engine, site_id=2)
        async with (
            app.router.lifespan_context(app),
            wrong_site.router.lifespan_context(wrong_site),
        ):

            async def read(
                secret: dict[str, Any],
                arguments: dict[str, Any],
                tool: str = "list_sales_products",
            ) -> Any:
                async with (
                    httpx.AsyncClient(
                        transport=httpx.ASGITransport(app=app),
                        headers={"Authorization": "Bearer " + secret["access_token"]},
                    ) as http,
                    streamable_http_client(
                        "http://127.0.0.1:24390/mcp", http_client=http
                    ) as (rx, tx, _),
                    ClientSession(rx, tx) as session,
                ):
                    await session.initialize()
                    return await session.call_tool(tool, arguments)

            selection = {
                "from_date": REPORT_DATE.isoformat(),
                "to_date": REPORT_DATE.isoformat(),
            }
            both = await asyncio.gather(
                *(read(member[2], selection) for member in members)
            )
            assert all(not r.isError for r in both)
            budgeted = await read(
                first[2],
                {
                    "anchor_date": REPORT_DATE.isoformat(),
                    "as_of": REPORT_DATE.isoformat(),
                    "sections": ["summary"],
                    "start_read_budget": True,
                },
                "get_sales_report_brief",
            )
            assert not budgeted.isError and budgeted.meta is not None
            reference = budgeted.meta["read_budget"]["reference"]
            stolen_budget = await read(
                second[2], selection | {"read_budget_reference": reference}
            )
            assert stolen_budget.isError
            assert stolen_budget.structuredContent["error"]["code"] == "scope_mismatch"
            # The rightful owner may continue from a fresh HTTP/SDK connection.
            assert not (
                await read(first[2], selection | {"read_budget_reference": reference})
            ).isError
            # A cursor from another employee must never be continued as this caller.
            stolen = await read(
                second[2],
                selection
                | {"expected_snapshot": both[0].structuredContent["snapshot"]},
            )
            assert (
                stolen.isError
                and stolen.structuredContent["error"]["next_action"] == "restart_read"
            )
            current_catalog = selection | {
                "catalog_version": str(style_analytics_case.catalog_version_id)
            }
            assert not (await read(first[2], current_catalog)).isError
            assert not (await read(manager, current_catalog)).isError

            async def status(secret: dict[str, Any], target: Any = app) -> int:
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=target)
                ) as http:
                    return (
                        await http.post(
                            "http://127.0.0.1:24390/mcp",
                            headers={
                                "Authorization": "Bearer " + secret["access_token"]
                            },
                            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
                        )
                    ).status_code

            assert await status(second[2], wrong_site) == 401
            migration = (
                style_analytics_case.publication_case.dataset_case.migration_engine
            )
            with migration.begin() as connection:
                connection.execute(
                    sa.text("UPDATE users SET status='disabled' WHERE id=:id"),
                    {"id": first[0]},
                )
            assert await status(first[2]) == 401
            assert not (await read(second[2], selection)).isError
            with migration.begin() as connection:
                connection.execute(
                    sa.text(
                        "INSERT INTO user_roles(user_id,role_id,assigned_at) "
                        "SELECT :id,id,UTC_TIMESTAMP(6) FROM roles "
                        "WHERE code='data_manager'"
                    ),
                    {"id": second[0]},
                )
            assert await status(second[2]) == 401
            assert not (await read(manager, selection)).isError

    asyncio.run(run())
    # The still-signed-in member cannot read another employee's activity.
    client.cookies.clear()
    _login(client, username=second[1], password="synthetic member password")
    activity = client.get("/api/analytics-access").json()["activity"]
    assert activity["state"] == "available"
    assert {item["user_id"] for item in activity["items"]} == {second[0]}
    if os.getenv("APP_TEST_MCP_GATEWAY") == "1":
        _verify_https_gateway(
            style_api_client, style_analytics_case, monkeypatch, tmp_path
        )


def _verify_https_gateway(
    style_api_client: TestClient,
    style_analytics_case: ApprovedStyleAnalyticsCase,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    from app.analytics_mcp.server import PARAMETERS

    from tests.integration.analytics_mcp_gateway_support import local_https_gateway

    client, engine = style_api_client, style_analytics_case.engine
    monkeypatch.setenv("CLSEN_ANALYTICS_MCP_PUBLIC_URL", "https://localhost/mcp")
    monkeypatch.setenv(
        "CLSEN_ANALYTICS_MCP_ACTIVITY_DB", str(tmp_path / "activity.sqlite")
    )
    ledger = client.get(
        "/api/dashboard/style-ledger",
        params={"from": REPORT_DATE.isoformat(), "to": REPORT_DATE.isoformat()},
    ).json()
    style_id = ledger["rows"][0]["style_id"]
    baseline = client.get(
        f"/api/dashboard/styles/{style_id}/analysis",
        params={
            "from": REPORT_DATE.isoformat(),
            "to": REPORT_DATE.isoformat(),
            "return_basis": "report_date",
        },
    ).json()
    members = []
    for _ in range(10):
        user_id, username = _create_user(
            engine, role="viewer", password="synthetic HTTPS member password"
        )
        client.cookies.clear()
        _login(client, username=username, password="synthetic HTTPS member password")
        members.append((user_id, username, _activate(client)))
    app = create_http_app(engine, site_id=1)
    with local_https_gateway(app, tmp_path / "gateway") as (url, context, held):

        async def run() -> dict[str, Any]:
            import ssl

            async with httpx.AsyncClient(
                verify=context, trust_env=False, timeout=10
            ) as http:
                deadline = time.monotonic() + 5
                while True:
                    try:
                        ready = await http.get(
                            url.removesuffix("/mcp") + "/edge-healthz"
                        )
                        assert ready.status_code == 200
                        break
                    except httpx.ConnectError as error:
                        if "CERTIFICATE_VERIFY_FAILED" in str(error):
                            raise
                        assert time.monotonic() < deadline
                        await asyncio.sleep(0.05)
                assert (await http.post(url)).status_code == 401
                denied = await http.post(
                    url,
                    headers={
                        "Authorization": "Bearer " + members[0][2]["access_token"],
                        "Host": "unapproved.example",
                    },
                    json={},
                )
                assert denied.status_code == 421
            async with httpx.AsyncClient(
                verify=ssl.create_default_context(), trust_env=False
            ) as untrusted:
                with pytest.raises(
                    httpx.ConnectError, match="CERTIFICATE_VERIFY_FAILED"
                ):
                    await untrusted.get(url)

            async def member_read(member: tuple[int, str, dict[str, Any]]) -> float:
                began = time.perf_counter()
                async with (
                    httpx.AsyncClient(
                        verify=context,
                        trust_env=False,
                        timeout=10,
                        headers={
                            "Authorization": "Bearer " + member[2]["access_token"]
                        },
                    ) as http,
                    streamable_http_client(url, http_client=http) as (rx, tx, _),
                    ClientSession(rx, tx) as session,
                ):
                    await session.initialize()
                    tools = await session.list_tools()
                    assert {tool.name for tool in tools.tools} == set(PARAMETERS)
                    result = await session.call_tool(
                        "get_sales_analysis",
                        {
                            "style_id": style_id,
                            "from_date": REPORT_DATE.isoformat(),
                            "to_date": REPORT_DATE.isoformat(),
                            "return_basis": "report_date",
                        },
                    )
                    assert not result.isError and result.structuredContent is not None
                    assert result.structuredContent["summary"]["values"] == {
                        key: baseline["summary"]["metrics"][key]["value"]
                        for key in ("units", "returns")
                    }
                return round((time.perf_counter() - began) * 1000, 1)

            elapsed = await asyncio.gather(*(member_read(m) for m in members))
            # Hold before the real MCP app to make this test's overload deterministic.
            async with httpx.AsyncClient(
                verify=context, trust_env=False, timeout=12
            ) as http:
                headers = {
                    "Authorization": "Bearer " + members[0][2]["access_token"],
                    "Accept": "application/json, text/event-stream",
                    "MCP-Protocol-Version": "2025-06-18",
                }
                body = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
                tasks = [
                    asyncio.create_task(
                        http.post(
                            url, headers=headers | {"X-Clsen-Test-Hold": "1"}, json=body
                        )
                    )
                    for _ in range(16)
                ]
                try:
                    deadline = time.monotonic() + 8
                    while held.entered < 16:
                        assert time.monotonic() < deadline, (
                            "gateway did not admit exactly 16 held calls"
                        )
                        await asyncio.sleep(0.02)
                    assert (
                        await http.post(url, headers=headers, json=body)
                    ).status_code == 503
                    assert held.entered == 16
                finally:
                    held.release.set()
                    resumed = await asyncio.gather(*tasks)
                assert all(r.status_code == 200 for r in resumed)
                assert (
                    await http.post(url, headers=headers, json=body)
                ).status_code == 200
                assert (
                    await http.post(url + "/api/admin/users", headers=headers, json={})
                ).status_code == 404
                assert held.container_name.startswith("clsen-mcp-gateway-test-")
                subprocess.run(
                    [
                        "docker",
                        "exec",
                        held.container_name,
                        "touch",
                        "/tmp/clsen-maintenance",
                    ],
                    check=True,
                    capture_output=True,
                    timeout=10,
                )
                try:
                    for method in ("GET", "POST", "DELETE"):
                        assert (
                            await http.request(method, url, headers=headers)
                        ).status_code == 503
                finally:
                    subprocess.run(
                        [
                            "docker",
                            "exec",
                            held.container_name,
                            "rm",
                            "/tmp/clsen-maintenance",
                        ],
                        check=True,
                        capture_output=True,
                        timeout=10,
                    )
                assert (
                    await http.post(url, headers=headers, json=body)
                ).status_code == 200
            return {
                "ten_distinct_accounts": True,
                "same_condition_values_match": True,
                "tls_ca_and_host_verified": True,
                "tool_count": len(PARAMETERS),
                "ten_account_session_read_ms": elapsed,
                "accepted_held_calls": 16,
                "overflow_status": 503,
                "recovered_status": 200,
                "automatic_replays": 0,
                "maintenance_http_status": 503,
                "maintenance_recovered_status": 200,
            }

        evidence = asyncio.run(run())
    activity = client.get("/api/analytics-access").json()["activity"]
    assert activity["state"] == "available"
    assert {item["user_id"] for item in activity["items"]} == {members[-1][0]}
    assert {item["grant_id"] for item in activity["items"]} == {
        members[-1][2]["grant"]["grant_id"]
    }
    (tmp_path / "gateway-result.json").write_text(
        json.dumps(evidence, indent=2), encoding="utf-8"
    )
    print("MCP_GATEWAY_EVIDENCE " + str(tmp_path / "gateway-result.json"))
