# ruff: noqa: RUF001
"""Store metadata administration and authenticated store choices."""

from typing import Annotated, Any, Literal, cast
from uuid import UUID

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.admin_management import (
    _AdminOperationKind,
    _begin_admin_operation,
    _command_digest,
    _finish_admin_operation,
    _insert_audit_event,
)
from app.api.dependencies import (
    get_current_site_context,
    get_database_session,
    require_principal,
    require_roles,
    require_write_roles,
)
from app.api.errors import ApiError
from app.auth.sessions import Principal
from app.site_context import CurrentSiteContext
from app.stores import accessible_stores, resolve_store_context

router = APIRouter(tags=["stores"])
_Session = Annotated[Session, Depends(get_database_session, scope="function")]
_Site = Annotated[CurrentSiteContext, Depends(get_current_site_context)]
_Principal = Annotated[Principal, Depends(require_principal)]
_Admin = Annotated[Principal, Depends(require_roles("admin"))]
_Writer = Annotated[Principal, Depends(require_write_roles("admin"))]
_Key = Annotated[UUID, Header(alias="Idempotency-Key")]


class StoreRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(min_length=1, max_length=64, pattern=r"^[a-z][a-z0-9_-]*$")
    display_name: str = Field(min_length=1, max_length=255)

    @field_validator("display_name")
    @classmethod
    def nonblank_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("店铺名称不能为空。")
        return value


class UpdateStoreRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: str = Field(min_length=1, max_length=255)
    status: Literal["active", "disabled"]
    expected_revision: int = Field(ge=1)

    @field_validator("display_name")
    @classmethod
    def nonblank_name(cls, value: str) -> str:
        return StoreRequest.nonblank_name(value)


class StoreAccessRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool
    expected_revision: int = Field(ge=0)


class BindScopeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    report_source_scope_id: int = Field(ge=1)
    legacy_default: bool = False


class StoreCommandResult(BaseModel):
    store_id: int
    revision: int


def _store(db: Session, site: int, store: int, *, lock: bool = False) -> Any:
    row = (
        db.execute(
            sa.text(
                "SELECT * FROM business_stores WHERE site_id=:site AND id=:store"
                + (" FOR UPDATE" if lock else "")
            ),
            {"site": site, "store": store},
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise ApiError(404, "store_not_found", "店铺不存在或不属于当前站点。")
    return row


def _start(
    db: Session,
    principal: Principal,
    key: UUID,
    kind: _AdminOperationKind,
    command: dict[str, object],
) -> tuple[bytes, StoreCommandResult | None]:
    db.execute(
        sa.text("INSERT IGNORE INTO store_activation(site_id,enabled) VALUES(:site,0)"),
        {"site": command["site_id"]},
    )
    db.execute(
        sa.text("SELECT revision FROM store_activation WHERE site_id=:site FOR UPDATE"),
        {"site": command["site_id"]},
    )
    digest = _command_digest(kind, command)
    replay = _begin_admin_operation(
        db,
        operation_token=key,
        operation_kind=kind,
        operation_digest=digest,
        actor_user_id=principal.user_id,
        contains_secret=False,
        expected_status_code=200,
    )
    return digest, StoreCommandResult.model_validate(replay) if replay else None


def _finish(
    db: Session,
    request: Request,
    principal: Principal,
    site: int,
    key: UUID,
    kind: _AdminOperationKind,
    digest: bytes,
    result: StoreCommandResult,
    payload: dict[str, object],
) -> StoreCommandResult:
    _insert_audit_event(
        db,
        request=request,
        principal=principal,
        event_type="stores." + kind,
        object_type="business_store",
        object_id=result.store_id,
        site_id=site,
        payload=payload,
    )
    _finish_admin_operation(
        db,
        operation_token=key,
        operation_kind=kind,
        operation_digest=digest,
        actor_user_id=principal.user_id,
        response_status_code=200,
        response=result,
    )
    return result


@router.get("/api/stores")
def store_choices(db: _Session, site: _Site, principal: _Principal) -> dict[str, Any]:
    return {
        "site_id": site.site_id,
        "configured": bool(
            db.scalar(
                sa.text("SELECT enabled FROM store_activation WHERE site_id=:site"),
                {"site": site.site_id},
            )
        ),
        "items": accessible_stores(db, site_id=site.site_id, principal=principal),
    }


@router.get("/api/stores/current")
def current_store(
    db: _Session,
    site: _Site,
    principal: _Principal,
    store_id: Annotated[int | None, Header(alias="X-Store-Id", ge=1)] = None,
) -> dict[str, Any]:
    from dataclasses import asdict

    return asdict(
        resolve_store_context(
            db,
            site_id=site.site_id,
            principal=principal,
            store_id=store_id,
        )
    )


@router.get("/api/admin/stores")
def list_stores(db: _Session, site: _Site, principal: _Admin) -> dict[str, Any]:
    rows = db.execute(
        sa.text("""
        SELECT s.*, r.report_source_scope_id,
               CASE WHEN d.store_id=s.id THEN 1 ELSE 0 END AS legacy_default
        FROM business_stores s
        LEFT JOIN store_report_scopes r ON r.site_id=s.site_id AND r.store_id=s.id
        LEFT JOIN store_legacy_defaults d ON d.site_id=s.site_id
        WHERE s.site_id=:site ORDER BY s.id
    """),
        {"site": site.site_id},
    ).mappings()
    return {
        "site_id": site.site_id,
        "items": [dict(row) for row in rows],
        "configured": bool(
            db.scalar(
                sa.text("SELECT enabled FROM store_activation WHERE site_id=:site"),
                {"site": site.site_id},
            )
        ),
    }


@router.get("/api/admin/store-report-sources")
def store_report_sources(
    db: _Session, site: _Site, principal: _Admin
) -> dict[str, Any]:
    rows = db.execute(
        sa.text("""
        SELECT r.id, r.seller_account_display_name, r.marketplace_scope_code,
               b.store_id, s.display_name AS store_display_name
        FROM report_source_scopes r
        LEFT JOIN store_report_scopes b
          ON b.report_source_scope_id=r.id AND b.site_id=r.site_id
        LEFT JOIN business_stores s ON s.id=b.store_id AND s.site_id=b.site_id
        WHERE r.site_id=:site ORDER BY r.id
    """),
        {"site": site.site_id},
    ).mappings()
    return {"site_id": site.site_id, "items": [dict(row) for row in rows]}


@router.post("/api/admin/stores", response_model=StoreCommandResult)
def create_store(
    payload: StoreRequest,
    request: Request,
    db: _Session,
    site: _Site,
    principal: _Writer,
    key: _Key,
) -> StoreCommandResult:
    kind: _AdminOperationKind = "create_store"
    command = {"site_id": site.site_id, **payload.model_dump()}
    digest, replay = _start(db, principal, key, kind, command)
    if replay:
        return replay
    try:
        inserted = db.execute(
            sa.text("""
            INSERT INTO business_stores(site_id,code,display_name,status,revision)
            VALUES(:site,:code,:name,'active',1)
        """),
            {"site": site.site_id, "code": payload.code, "name": payload.display_name},
        )
    except IntegrityError as error:
        if getattr(error.orig, "args", (None,))[0] != 1062:
            raise
        raise ApiError(409, "store_code_conflict", "该店铺编码已存在。") from error
    identity = cast(CursorResult[Any], inserted).lastrowid
    if identity is None:
        raise RuntimeError("database did not return the store identity")
    result = StoreCommandResult(store_id=int(identity), revision=1)
    return _finish(
        db, request, principal, site.site_id, key, kind, digest, result, command
    )


@router.put("/api/admin/stores/{store_id}", response_model=StoreCommandResult)
def update_store(
    store_id: int,
    payload: UpdateStoreRequest,
    request: Request,
    db: _Session,
    site: _Site,
    principal: _Writer,
    key: _Key,
) -> StoreCommandResult:
    kind: _AdminOperationKind = "update_store"
    command = {"site_id": site.site_id, "store_id": store_id, **payload.model_dump()}
    digest, replay = _start(db, principal, key, kind, command)
    if replay:
        return replay
    row = _store(db, site.site_id, store_id, lock=True)
    if row["revision"] != payload.expected_revision:
        raise ApiError(
            409, "store_revision_conflict", "店铺资料已变化，请刷新后再保存。"
        )
    db.execute(
        sa.text("""
        UPDATE business_stores SET display_name=:name,status=:status,revision=revision+1
        WHERE site_id=:site AND id=:store
    """),
        {
            "site": site.site_id,
            "store": store_id,
            "name": payload.display_name,
            "status": payload.status,
        },
    )
    result = StoreCommandResult(
        store_id=store_id, revision=payload.expected_revision + 1
    )
    return _finish(
        db, request, principal, site.site_id, key, kind, digest, result, command
    )


@router.get("/api/admin/stores/{store_id}/users")
def store_users(
    store_id: int, db: _Session, site: _Site, principal: _Admin
) -> dict[str, Any]:
    _store(db, site.site_id, store_id)
    rows = db.execute(
        sa.text("""
        SELECT a.user_id,a.enabled,a.revision,u.display_name,u.status
        FROM store_user_access a JOIN users u ON u.id=a.user_id
        WHERE a.site_id=:site AND a.store_id=:store ORDER BY a.user_id
    """),
        {"site": site.site_id, "store": store_id},
    ).mappings()
    return {"store_id": store_id, "items": [dict(row) for row in rows]}


@router.put(
    "/api/admin/stores/{store_id}/users/{user_id}", response_model=StoreCommandResult
)
def set_store_access(
    store_id: int,
    user_id: int,
    payload: StoreAccessRequest,
    request: Request,
    db: _Session,
    site: _Site,
    principal: _Writer,
    key: _Key,
) -> StoreCommandResult:
    kind: _AdminOperationKind = "set_store_access"
    command = {
        "site_id": site.site_id,
        "store_id": store_id,
        "user_id": user_id,
        **payload.model_dump(),
    }
    digest, replay = _start(db, principal, key, kind, command)
    if replay:
        return replay
    _store(db, site.site_id, store_id, lock=True)
    if (
        db.scalar(
            sa.text("SELECT id FROM users WHERE id=:user FOR UPDATE"), {"user": user_id}
        )
        is None
    ):
        raise ApiError(404, "user_not_found", "账号不存在。")
    row = db.execute(
        sa.text("""
        SELECT revision FROM store_user_access
        WHERE site_id=:site AND store_id=:store AND user_id=:user FOR UPDATE
    """),
        {"site": site.site_id, "store": store_id, "user": user_id},
    ).one_or_none()
    revision = int(row[0]) if row else 0
    if revision != payload.expected_revision:
        raise ApiError(
            409, "store_access_revision_conflict", "店铺授权已变化，请刷新后再保存。"
        )
    params = {
        "site": site.site_id,
        "store": store_id,
        "user": user_id,
        "enabled": payload.enabled,
        "revision": revision + 1,
    }
    if row:
        db.execute(
            sa.text("""
            UPDATE store_user_access SET enabled=:enabled,revision=:revision
            WHERE site_id=:site AND store_id=:store AND user_id=:user
        """),
            params,
        )
    else:
        db.execute(
            sa.text("""
            INSERT INTO store_user_access(site_id,store_id,user_id,enabled,revision)
            VALUES(:site,:store,:user,:enabled,:revision)
        """),
            params,
        )
    result = StoreCommandResult(store_id=store_id, revision=revision + 1)
    return _finish(
        db, request, principal, site.site_id, key, kind, digest, result, command
    )


@router.post(
    "/api/admin/stores/{store_id}/report-scope", response_model=StoreCommandResult
)
def bind_store_scope(
    store_id: int,
    payload: BindScopeRequest,
    request: Request,
    db: _Session,
    site: _Site,
    principal: _Writer,
    key: _Key,
) -> StoreCommandResult:
    kind: _AdminOperationKind = "bind_store_scope"
    command = {"site_id": site.site_id, "store_id": store_id, **payload.model_dump()}
    digest, replay = _start(db, principal, key, kind, command)
    if replay:
        return replay
    row = _store(db, site.site_id, store_id, lock=True)
    if row["status"] != "active":
        raise ApiError(409, "store_disabled", "请先启用店铺。")
    if (
        db.scalar(
            sa.text("""
        SELECT id FROM report_source_scopes WHERE site_id=:site AND id=:scope
    """),
            {"site": site.site_id, "scope": payload.report_source_scope_id},
        )
        is None
    ):
        raise ApiError(
            404, "report_scope_not_found", "来源范围不存在或不属于当前站点。"
        )
    try:
        existing_scope = db.scalar(
            sa.text("""
            SELECT report_source_scope_id FROM store_report_scopes
            WHERE site_id=:site AND store_id=:store
            """),
            {"site": site.site_id, "store": store_id},
        )
        if (
            existing_scope is not None
            and existing_scope != payload.report_source_scope_id
        ):
            raise ApiError(
                409, "store_scope_already_bound", "店铺已有固定来源，不能覆盖历史关联。"
            )
        if existing_scope is None:
            db.execute(
                sa.text("""
            INSERT INTO store_report_scopes(
                site_id,store_id,report_source_scope_id,created_by)
            VALUES(:site,:store,:scope,:actor)
        """),
                {
                    "site": site.site_id,
                    "store": store_id,
                    "scope": payload.report_source_scope_id,
                    "actor": principal.user_id,
                },
            )
        if payload.legacy_default:
            db.execute(
                sa.text("""
                INSERT INTO store_legacy_defaults(site_id,store_id,created_by)
                VALUES(:site,:store,:actor)
            """),
                {"site": site.site_id, "store": store_id, "actor": principal.user_id},
            )
    except IntegrityError as error:
        if getattr(error.orig, "args", (None,))[0] != 1062:
            raise
        raise ApiError(
            409,
            "store_scope_already_bound",
            "店铺、来源或旧路径默认归属已绑定；不能覆盖历史关联。",
        ) from error
    db.execute(
        sa.text("UPDATE business_stores SET revision=revision+1 WHERE id=:store"),
        {"store": store_id},
    )
    result = StoreCommandResult(store_id=store_id, revision=int(row["revision"]) + 1)
    return _finish(
        db, request, principal, site.site_id, key, kind, digest, result, command
    )


class SetupAssignment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sku_id: int = Field(ge=1)
    store_id: int | None = Field(default=None, ge=1)


class SetupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    assignments: list[SetupAssignment] = Field(default_factory=list, max_length=10000)


class ActivateRequest(SetupRequest):
    expected_digest: str = Field(pattern=r"^[0-9a-f]{64}$")


def _setup(
    db: Session, site: CurrentSiteContext, request: Request, payload: SetupRequest
) -> dict[str, Any]:
    from app.production.client import production_request
    from app.store_setup import setup_preview

    production = production_request(
        request.app.state.settings, site, "GET", "store-setup-preview"
    )
    if not isinstance(production, dict) or not isinstance(
        production.get("blockers"), list
    ):
        raise ApiError(503, "store_setup_unavailable", "仓库配置核对未完成，不能启用。")
    return setup_preview(
        db, site.site_id, [row.model_dump() for row in payload.assignments], production
    )


@router.post("/api/admin/store-setup/preview")
def preview_setup(
    payload: SetupRequest,
    request: Request,
    db: _Session,
    site: _Site,
    principal: _Writer,
) -> dict[str, Any]:
    db.execute(
        sa.text("INSERT IGNORE INTO store_activation(site_id,enabled) VALUES(:site,0)"),
        {"site": site.site_id},
    )
    # Lock before the cross-service read so Java mutations cannot race the
    # reviewed warehouse snapshot. The read-only setup endpoint takes no mode lock.
    db.execute(
        sa.text("SELECT revision FROM store_activation WHERE site_id=:site FOR UPDATE"),
        {"site": site.site_id},
    )
    return _setup(db, site, request, payload)


@router.post("/api/admin/store-setup/activate", response_model=StoreCommandResult)
def activate_setup(
    payload: ActivateRequest,
    request: Request,
    db: _Session,
    site: _Site,
    principal: _Writer,
    key: _Key,
) -> StoreCommandResult:
    kind: _AdminOperationKind = "activate_stores"
    command = {"site_id": site.site_id, **payload.model_dump()}
    digest, replay = _start(db, principal, key, kind, command)
    if replay:
        return replay
    preview = _setup(db, site, request, payload)
    if preview["digest"] != payload.expected_digest:
        raise ApiError(409, "store_setup_stale", "配置或目录已变化，请重新预览。")
    if preview["blockers"]:
        raise ApiError(409, "store_setup_incomplete", "；".join(preview["blockers"]))
    for item in preview["items"]:
        if item["attribution"] is not None:
            continue
        after = item["after"]
        db.execute(
            sa.text(
                "INSERT INTO "
                "product_sku_ownership(site_id,sku_id,store_id,attribution,confirmed_by,reason)"
                " VALUES(:site,:sku,:store,:state,:actor,'首次店铺启用逐SKU预览确认')"
            ),
            {
                "site": site.site_id,
                "sku": item["sku_id"],
                "store": after["store_id"],
                "state": after["attribution"],
                "actor": principal.user_id,
            },
        )
    db.execute(
        sa.text(
            "UPDATE store_activation SET enabled=1,revision=revision+1 "
            "WHERE site_id=:site"
        ),
        {"site": site.site_id},
    )
    revision = int(
        db.scalar(
            sa.text("SELECT revision FROM store_activation WHERE site_id=:site"),
            {"site": site.site_id},
        )
    )
    return _finish(
        db,
        request,
        principal,
        site.site_id,
        key,
        kind,
        digest,
        StoreCommandResult(store_id=preview["default_store_id"], revision=revision),
        {"setup_digest": payload.expected_digest, "stock_effect": False},
    )
