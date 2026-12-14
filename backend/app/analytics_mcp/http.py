"""Official Streamable HTTP using knowledge MCP's private read-adapter pattern."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Any

import anyio
import httpx
from fastapi import Depends, FastAPI, Request
from mcp.server.auth.middleware.auth_context import (
    AuthContextMiddleware,
    get_access_token,
)
from mcp.server.auth.middleware.bearer_auth import (
    BearerAuthBackend,
    RequireAuthMiddleware,
)
from mcp.server.auth.provider import AccessToken
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import CallToolResult
from sqlalchemy.engine import Engine
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.authentication import AuthenticationMiddleware
from starlette.responses import JSONResponse
from starlette.routing import Route

from app.analytics_mcp.access import READ_SCOPE, VerifiedGrant, verify_token
from app.analytics_mcp.activity import McpActivity, configured_path
from app.analytics_mcp.client import AnalyticsClient, ReadError
from app.analytics_mcp.server import PARAMETERS, create_server
from app.api.dependencies import require_principal
from app.api.errors import ApiError
from app.auth.sessions import Principal
from app.db.session import create_session_factory
from app.site_context import resolve_current_site_context

READ_ROUTES = {
    ("GET", "/api/auth/me"),
    ("GET", "/api/dashboard/sales-availability"),
    ("GET", "/api/dashboard/sales-report"),
    ("GET", "/api/dashboard/return-comments"),
    ("GET", "/api/dashboard/sales-identity-links"),
    ("GET", "/api/dashboard/analysis-fields"),
    ("GET", "/api/dashboard/style-ledger"),
    ("GET", "/api/dashboard/styles/{style_id}/analysis"),
    ("GET", "/api/dashboard/styles/{style_id}/analysis-preview"),
}


class AccountTokenVerifier:
    def __init__(self, engine: Engine, site_id: int):
        self.factory = create_session_factory(engine)
        self.site_id = site_id

    def _verify(self, token: str) -> VerifiedGrant | None:
        with self.factory() as session:
            grant = verify_token(session, token)
            if grant is None or grant.site_id != self.site_id:
                return None
            site = resolve_current_site_context(session, grant.principal)
            return grant if site.site_id == grant.site_id else None

    async def verify_token(self, token: str) -> AccessToken | None:
        grant = await anyio.to_thread.run_sync(self._verify, token)
        if grant is None:
            return None
        return AccessToken(
            token=token,
            client_id=grant.grant_id,
            subject=f"mcp:{grant.principal.user_id}",
            scopes=[READ_SCOPE],
            expires_at=int(grant.expires_at.timestamp()),
            claims={"user_id": grant.principal.user_id, "site_id": grant.site_id},
        )

    async def current(self) -> VerifiedGrant:
        token = get_access_token()
        grant = (
            await anyio.to_thread.run_sync(self._verify, token.token) if token else None
        )
        if grant is None:
            raise ReadError("unauthenticated")
        return grant


def create_http_app(
    engine: Engine,
    *,
    site_id: int,
    allowed_hosts: tuple[str, ...] = ("localhost:*", "127.0.0.1:*"),
    allowed_origins: tuple[str, ...] = (),
) -> Starlette:
    """Bind an already-initialized database. Never migrate, create users or load .env.

    As in the product knowledge project, the private API has no listener and is
    not mounted on the public MCP application. Bearer credentials never become
    web sessions and cannot invoke account/grant administration or business writes.
    """
    verifier = AccountTokenVerifier(engine, site_id)

    async def read_principal(request: Request) -> Principal:
        grant = await verifier.current()
        route = request.scope.get("route")
        if (request.method, getattr(route, "path", "")) not in READ_ROUTES:
            raise ApiError(
                403, "forbidden", "This credential permits only analytics reads."
            )
        return grant.principal

    reads = FastAPI(
        dependencies=[Depends(read_principal)],
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    reads.state.session_factory = create_session_factory(engine)
    reads.state.database_engine = engine
    from app.analytics.read_budget import configured_read_budget

    reads.state.analytics_read_budget = configured_read_budget("CLSEN")
    reads.dependency_overrides[require_principal] = read_principal

    @reads.exception_handler(ApiError)
    async def api_error(request: Request, error: ApiError) -> JSONResponse:
        return JSONResponse({"error": error.detail}, status_code=error.status_code)

    from app.api.sales_identity_links import router as identity_router
    from app.api.sales_reports import router as reports_router
    from app.api.style_analysis import router as analysis_router
    from app.api.style_analytics import router as style_router

    reads.include_router(identity_router)
    reads.include_router(reports_router)
    reads.include_router(analysis_router)
    reads.include_router(style_router)

    @reads.get("/api/auth/me")
    async def whoami(
        principal: Annotated[Principal, Depends(read_principal)],
    ) -> dict[str, Any]:
        return {"id": principal.user_id, "roles": sorted(principal.roles)}

    http = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=reads),
        base_url="http://private-analytics-read",
        trust_env=False,
        follow_redirects=False,
        timeout=30,
    )
    client = AnalyticsClient(
        http, expected_site_id=str(site_id), require_dedicated_viewer=False
    )
    activity_path = configured_path()
    activity = McpActivity(activity_path) if activity_path else None

    async def observe(
        name: str, arguments: dict[str, Any], result: CallToolResult, elapsed: int
    ) -> None:
        token = get_access_token()
        if not activity or not token or not token.claims:
            return
        user_id = int(token.claims["user_id"])
        try:
            import json

            validated = (
                PARAMETERS[name]
                .model_validate_json(json.dumps(arguments), strict=True)
                .model_dump(mode="json")
            )
        except ValueError, KeyError:
            validated = {}
        selection = {
            key: value
            for key, value in validated.items()
            if key
            in {
                "style_id",
                "sku_id",
                "style_ids",
                "sku_ids",
                "from_date",
                "to_date",
                "cycle",
                "anchor_date",
                "as_of",
                "return_basis",
                "view",
                "page",
            }
        }
        payload = result.structuredContent or {}
        error = payload.get("error", {})
        try:
            await anyio.to_thread.run_sync(
                lambda: activity.record(
                    site_id=site_id,
                    user_id=user_id,
                    grant_id=token.client_id,
                    tool=name if name in PARAMETERS else "unknown_tool",
                    elapsed_ms=elapsed,
                    error_code=error.get("code") if result.isError else None,
                    snapshot=payload.get("snapshot"),
                    selection=selection,
                )
            )
        except Exception:
            logging.getLogger(__name__).warning("analytics_mcp_activity_write_failed")

    manager = StreamableHTTPSessionManager(
        create_server(client, observe),
        stateless=True,
        json_response=True,
        max_request_body_size=1_048_576,
        security_settings=TransportSecuritySettings(
            allowed_hosts=list(allowed_hosts), allowed_origins=list(allowed_origins)
        ),
    )

    @asynccontextmanager
    async def lifespan(app: Starlette) -> AsyncIterator[None]:
        async with http, manager.run():
            yield

    return Starlette(
        routes=[
            Route(
                "/mcp",
                RequireAuthMiddleware(manager.handle_request, [READ_SCOPE]),
                methods=["GET", "POST", "DELETE"],
            )
        ],
        middleware=[
            Middleware(AuthenticationMiddleware, backend=BearerAuthBackend(verifier)),
            Middleware(AuthContextMiddleware),
        ],
        lifespan=lifespan,
    )
