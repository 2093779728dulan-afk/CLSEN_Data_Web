"""Web-session-only MCP grant management. Bearer tokens cannot manage access."""

import os
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.analytics_mcp.access import McpAccess, endpoint_url
from app.analytics_mcp.activity import McpActivity, configured_path
from app.api.dependencies import (
    get_current_site_context,
    get_database_session,
    require_csrf_principal,
    require_principal,
)
from app.api.errors import ApiError
from app.auth.sessions import Principal
from app.site_context import CurrentSiteContext
from app.stores import accessible_stores

router = APIRouter(prefix="/api/analytics-access", tags=["analytics-access"])
_Session = Annotated[Session, Depends(get_database_session, scope="function")]
_Principal = Annotated[Principal, Depends(require_principal)]
_Writer = Annotated[Principal, Depends(require_csrf_principal)]
_Site = Annotated[CurrentSiteContext, Depends(get_current_site_context)]


class GrantResponse(BaseModel):
    grant_id: str
    site_id: int
    store_id: int | None = None
    report_source_scope_id: int | None = None
    allowed_store_ids: list[int] = Field(default_factory=list)
    user_id: int
    username: str
    display_name: str
    created_by: int
    state: Literal[
        "pending", "active", "revoked", "expired", "account_disabled", "account_changed"
    ]
    expires_at: datetime
    version: int
    created_at: datetime
    activated_at: datetime | None
    revoked_at: datetime | None
    replaces_grant_id: str | None


class ActivityEntry(BaseModel):
    id: int
    site_id: int
    user_id: int
    grant_id: str
    queried_at: datetime
    tool: str
    elapsed_ms: int
    error_code: str | None
    snapshot: str | None
    selection: dict[str, Any]


class AccessActivity(BaseModel):
    state: Literal["not_configured", "no_calls", "available", "unavailable"]
    items: list[ActivityEntry]


class AccessStore(BaseModel):
    store_id: int
    display_name: str
    report_source_scope_id: int | None


class AccessResponse(BaseModel):
    public_url: str | None
    service_name: Literal["clsen-sales-analytics"] = "clsen-sales-analytics"
    site_id: int
    site_code: str
    read_only: Literal[True] = True
    can_manage_members: bool
    grants: list[GrantResponse]
    available_stores: list[AccessStore] = Field(default_factory=list)
    activity: AccessActivity = Field(
        default_factory=lambda: AccessActivity(state="not_configured", items=[])
    )


class CreateGrantRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_id: int | None = Field(default=None, ge=1)
    store_id: int | None = Field(default=None, ge=1)
    store_ids: list[Annotated[int, Field(ge=1, strict=True)]] | None = Field(
        default=None, min_length=1, max_length=50
    )
    days: int = Field(default=7, ge=1, le=365)


class ChangeGrantRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)


class ExpiryRequest(ChangeGrantRequest):
    days: int = Field(ge=1, le=365)


class SecretGrantResponse(BaseModel):
    grant: GrantResponse
    access_token: str | None = Field(default=None, repr=False)


def _url(request: Request) -> str | None:
    return endpoint_url(
        os.getenv("CLSEN_ANALYTICS_MCP_PUBLIC_URL"),
        allow_loopback=request.app.state.settings.environment
        in {"test", "development"},
    )


def _headers(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"


@router.get("", response_model=AccessResponse)
def access_status(
    principal: _Principal,
    site: _Site,
    session: _Session,
    request: Request,
    response: Response,
    all_members: bool = False,
) -> AccessResponse:
    _headers(response)
    path = configured_path()
    if all_members and "admin" not in principal.roles:
        raise ApiError(403, "role_forbidden", "Administrator access is required.")
    return AccessResponse(
        activity=AccessActivity.model_validate(
            McpActivity(path).recent(
                site_id=site.site_id, user_id=None if all_members else principal.user_id
            )
            if path
            else {"state": "not_configured", "items": []}
        ),
        public_url=_url(request),
        site_id=site.site_id,
        site_code=site.site_code,
        can_manage_members="admin" in principal.roles,
        available_stores=[
            AccessStore.model_validate(row)
            for row in accessible_stores(
                session, site_id=site.site_id, principal=principal
            )
        ],
        grants=[
            GrantResponse.model_validate(g)
            for g in McpAccess(session, principal, site.site_id).list(
                all_members=all_members
            )
        ],
    )


@router.post("/grants", response_model=GrantResponse, status_code=201)
def create_grant(
    body: CreateGrantRequest,
    principal: _Writer,
    site: _Site,
    session: _Session,
    request: Request,
    response: Response,
) -> GrantResponse:
    _headers(response)
    if _url(request) is None:
        raise ApiError(
            409,
            "mcp_endpoint_unconfigured",
            "The MCP endpoint has not been configured.",
        )
    result = McpAccess(session, principal, site.site_id).create(
        user_id=body.user_id,
        store_id=body.store_id,
        store_ids=body.store_ids,
        days=body.days,
        request_id=request.state.request_id,
    )
    return GrantResponse.model_validate(result)


@router.post("/grants/{grant_id}/{action}", response_model=SecretGrantResponse)
def change_grant(
    grant_id: Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")],
    action: Literal["activate", "rotate", "revoke"],
    body: ChangeGrantRequest,
    principal: _Writer,
    site: _Site,
    session: _Session,
    request: Request,
    response: Response,
) -> SecretGrantResponse:
    _headers(response)
    if action != "revoke" and _url(request) is None:
        raise ApiError(
            409,
            "mcp_endpoint_unconfigured",
            "The MCP endpoint has not been configured.",
        )
    return SecretGrantResponse.model_validate(
        McpAccess(session, principal, site.site_id).change(
            grant_id,
            action,
            body.expected_version,
            request_id=request.state.request_id,
        )
    )


@router.patch("/grants/{grant_id}/expiry", response_model=GrantResponse)
def change_expiry(
    grant_id: Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")],
    body: ExpiryRequest,
    principal: _Writer,
    site: _Site,
    session: _Session,
    request: Request,
    response: Response,
) -> GrantResponse:
    _headers(response)
    result = McpAccess(session, principal, site.site_id).change(
        grant_id,
        "expiry",
        body.expected_version,
        days=body.days,
        request_id=request.state.request_id,
    )
    return GrantResponse.model_validate(result["grant"])
