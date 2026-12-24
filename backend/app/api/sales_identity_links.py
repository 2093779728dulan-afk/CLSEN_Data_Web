"""Account-scoped reading and explicit CSRF-protected identity confirmation."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.analytics.knowledge_links import (
    LinkConfirmation,
    LinkQuery,
    LinkResponse,
    confirm_link,
    read_links,
)
from app.api.dependencies import get_database_session, require_csrf_principal
from app.api.style_analytics import StyleContext, _Principal
from app.auth.sessions import Principal

router = APIRouter(prefix="/api/dashboard/sales-identity-links", tags=["sales-reports"])
_Session = Annotated[Session, Depends(get_database_session, scope="function")]


@router.get("", response_model=LinkResponse)
def identity_links(
    query: Annotated[LinkQuery, Query()],
    site: StyleContext,
    principal: _Principal,
    session: _Session,
    response: Response,
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    return read_links(
        session,
        site.site_id,
        principal,
        query,
        report_source_scope_id=site.report_source_scope_id,
        authorization_stamp=site.store_authorization_stamp,
    )


@router.post("")
def confirm_identity_link(
    body: LinkConfirmation,
    site: StyleContext,
    principal: Annotated[Principal, Depends(require_csrf_principal)],
    session: _Session,
    response: Response,
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    return confirm_link(
        session,
        site.site_id,
        principal,
        body,
        report_source_scope_id=site.report_source_scope_id,
    )
