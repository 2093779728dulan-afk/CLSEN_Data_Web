# ruff: noqa: RUF001
"""Store selection is authorization, separate from shared physical stock.

All callers pass the authenticated principal and server-resolved site. An absent
selection can resolve only an authorized unique store or a reviewed legacy
default. Neither an admin role nor a null receipt attribution grants warehouse
access implicitly.
"""

import hashlib
import json
from dataclasses import dataclass, replace
from typing import Any

import sqlalchemy as sa

from app.api.errors import ApiError
from app.auth.sessions import Principal
from app.site_context import CurrentSiteContext


@dataclass(frozen=True, slots=True)
class StoreContext:
    store_id: int
    code: str
    display_name: str
    revision: int
    access_revision: int
    report_source_scope_id: int | None
    authorization_stamp: str
    legacy_default: bool = False


_ACCESS = """
    SELECT s.id AS store_id, s.code, s.display_name, s.revision,
           a.revision AS access_revision, r.report_source_scope_id,
           CASE WHEN d.store_id=s.id THEN 1 ELSE 0 END AS legacy_default
    FROM business_stores s
    JOIN store_user_access a ON a.site_id=s.site_id AND a.store_id=s.id
    LEFT JOIN store_report_scopes r ON r.site_id=s.site_id AND r.store_id=s.id
    LEFT JOIN store_legacy_defaults d ON d.site_id=s.site_id
    WHERE s.site_id=:site AND a.user_id=:user AND a.enabled=1
      AND s.status='active'
"""


def accessible_stores(
    db: Any, *, site_id: int, principal: Principal
) -> list[dict[str, Any]]:
    if not db.scalar(
        sa.text("SELECT enabled FROM store_activation WHERE site_id=:site FOR SHARE"),
        {"site": site_id},
    ):
        return []
    return [
        dict(row)
        for row in db.execute(
            sa.text(_ACCESS + " ORDER BY s.id"),
            {"site": site_id, "user": principal.user_id},
        ).mappings()
    ]


def resolve_store_context(
    db: Any,
    *,
    site_id: int,
    principal: Principal,
    store_id: int | None = None,
    lock: bool = False,
) -> StoreContext:
    if store_id is not None and (isinstance(store_id, bool) or store_id < 1):
        raise ApiError(422, "store_selection_invalid", "请选择有效店铺。")
    if not db.scalar(
        sa.text("SELECT enabled FROM store_activation WHERE site_id=:site FOR SHARE"),
        {"site": site_id},
    ):
        raise ApiError(
            409, "store_setup_pending", "店铺配置尚未启用，原业务入口保持可用。"
        )
    query = _ACCESS
    if store_id is not None:
        query += " AND s.id=:store"
    if lock:
        query += " FOR SHARE"
    rows = list(
        db.execute(
            sa.text(query),
            {
                "site": site_id,
                "user": principal.user_id,
                "store": store_id,
            },
        ).mappings()
    )
    if not rows:
        raise ApiError(403, "store_forbidden", "当前账号无权使用该店铺，或店铺已停用。")
    if store_id is None and len(rows) > 1:
        rows = [row for row in rows if row["legacy_default"] == 1]
    if len(rows) != 1:
        raise ApiError(409, "store_selection_required", "请明确选择本次使用的店铺。")
    row = rows[0]
    stamp = hashlib.sha256(
        json.dumps(
            {
                "site": site_id,
                "user": principal.user_id,
                "store": int(row["store_id"]),
                "store_revision": int(row["revision"]),
                "access_revision": int(row["access_revision"]),
                "scope": row["report_source_scope_id"],
                "legacy_default": bool(row["legacy_default"]),
                "roles": sorted(principal.roles),
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    return StoreContext(
        store_id=int(row["store_id"]),
        code=str(row["code"]),
        display_name=str(row["display_name"]),
        revision=int(row["revision"]),
        access_revision=int(row["access_revision"]),
        report_source_scope_id=(
            int(row["report_source_scope_id"])
            if row["report_source_scope_id"] is not None
            else None
        ),
        authorization_stamp=stamp,
        legacy_default=bool(row["legacy_default"]),
    )


def require_report_scope(context: StoreContext) -> int:
    if context.report_source_scope_id is None:
        raise ApiError(
            409,
            "store_reports_uninitialized",
            "该店铺尚未接入经营日报来源，请先完成来源设置；缺报不能按零处理。",
        )
    return context.report_source_scope_id


def business_context(
    db: Any,
    *,
    site: CurrentSiteContext,
    principal: Principal,
    store_id: int | None = None,
    reports: bool = False,
) -> CurrentSiteContext:
    """Activate store selection only after the explicit metadata setup.

    An upgraded but unconfigured single-source installation retains its old
    path. After explicit activation, missing membership fails closed. This allows
    schema installation before reviewed attribution, without manufacturing a
    default or granting access to the first newly created store.
    """
    configured = db.scalar(
        sa.text("SELECT enabled FROM store_activation WHERE site_id=:site FOR SHARE"),
        {"site": site.site_id},
    )
    if not configured and store_id is None:
        return site
    store = resolve_store_context(
        db,
        site_id=site.site_id,
        principal=principal,
        store_id=store_id,
    )
    if reports:
        require_report_scope(store)
    return replace(
        site,
        store_id=store.store_id,
        store_display_name=store.display_name,
        report_source_scope_id=store.report_source_scope_id,
        store_authorization_stamp=store.authorization_stamp,
        is_legacy_store=store.legacy_default,
    )
