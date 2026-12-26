"""Authorize source-bearing catalog resources without copying shared products."""

from typing import Any

import sqlalchemy as sa

from app.api.errors import ApiError
from app.auth.sessions import Principal
from app.site_context import CurrentSiteContext, resolve_current_site_context
from app.stores import business_context


def export_predicate(
    context: CurrentSiteContext, export_column: str, site_column: str
) -> tuple[str, dict[str, Any]]:
    if context.store_id is None:
        return "1=1", {}
    # Column expressions are internal constants, never request values.
    return (
        """EXISTS (
        SELECT 1 FROM catalog_exports access_export
        LEFT JOIN fact_snapshot_tuples access_tuple
          ON access_tuple.id=access_export.fact_snapshot_tuple_id
         AND access_tuple.site_id=access_export.site_id
        LEFT JOIN catalog_export_payloads access_payload
          ON access_payload.export_id=access_export.id
         AND access_payload.site_id=access_export.site_id
        WHERE access_export.id="""
        + export_column
        + """
          AND access_export.site_id="""
        + site_column
        + """
          AND (
            CAST(JSON_UNQUOTE(JSON_EXTRACT(access_payload.evidence_payload_json,
                '$.production_source.business_store_id')) AS UNSIGNED)=:access_store
            OR (
              JSON_EXTRACT(access_payload.evidence_payload_json,
                '$.production_source.business_store_id') IS NULL
              AND (
                access_tuple.report_source_scope_id=:access_scope
                OR CAST(JSON_UNQUOTE(JSON_EXTRACT(
                    access_payload.evidence_payload_json,
                    '$.production_source.report_source_scope_id'))
                    AS UNSIGNED)=:access_scope
                OR (access_tuple.report_source_scope_id IS NULL AND EXISTS (
                    SELECT 1 FROM store_legacy_defaults access_default
                    WHERE access_default.site_id=access_export.site_id
                      AND access_default.store_id=:access_store
                ))
              )
            )
          )
          AND (access_tuple.report_source_scope_id IS NULL
               OR access_tuple.report_source_scope_id=:access_scope)
          AND NOT EXISTS (
            SELECT 1 FROM JSON_TABLE(COALESCE(JSON_EXTRACT(
              access_payload.evidence_payload_json,
              '$.production_source.bindings'),JSON_OBJECT()),
              '$.*' COLUMNS(scope_id BIGINT PATH '$')) access_binding
            WHERE access_binding.scope_id<>COALESCE(:access_scope,0)
          )
          AND (JSON_EXTRACT(access_payload.evidence_payload_json,
                 '$.production_source.report_source_scope_id') IS NULL
               OR JSON_TYPE(JSON_EXTRACT(access_payload.evidence_payload_json,
                 '$.production_source.report_source_scope_id'))='NULL'
               OR CAST(JSON_UNQUOTE(JSON_EXTRACT(
                 access_payload.evidence_payload_json,
                 '$.production_source.report_source_scope_id')) AS UNSIGNED)
                   =:access_scope)
    )""",
        {
            "access_store": context.store_id,
            "access_scope": context.report_source_scope_id,
        },
    )


def require_export_access(
    connection: Any, context: CurrentSiteContext, export_id: int
) -> None:
    if context.store_id is None:
        return
    predicate, params = export_predicate(
        context, "access_target.id", "access_target.site_id"
    )
    found = connection.scalar(
        sa.text(
            "SELECT access_target.id FROM catalog_exports access_target "
            "WHERE access_target.id=:access_id AND access_target.site_id=:access_site "
            "AND " + predicate
        ),
        params | {"access_id": export_id, "access_site": context.site_id},
    )
    if found is None:
        raise ApiError(403, "catalog_source_forbidden", "所选店铺无权读取此商品来源。")


def require_import_access(
    connection: Any, context: CurrentSiteContext, import_id: int
) -> None:
    if context.store_id is None:
        return
    export = connection.scalar(
        sa.text("SELECT export_id FROM catalog_imports WHERE id=:id AND site_id=:site"),
        {"id": import_id, "site": context.site_id},
    )
    if export is None:
        raise ApiError(404, "catalog_import_not_found", "未找到该审核批次。")
    require_export_access(connection, context, int(export))


def require_actor_export_access(
    connection: Any, *, site_id: int, actor_id: int, export_id: int
) -> None:
    """Recheck a queued actor before reading original bytes or producing output."""
    configured = connection.scalar(
        sa.text("SELECT enabled FROM store_activation WHERE site_id=:site FOR SHARE"),
        {"site": site_id},
    )
    if not configured:
        return
    subject = (
        connection.execute(
            sa.text("""
        SELECT u.status,(SELECT GROUP_CONCAT(r.code ORDER BY r.code)
          FROM user_roles ur JOIN roles r ON r.id=ur.role_id
          WHERE ur.user_id=u.id) AS roles
        FROM users u WHERE u.id=:actor
    """),
            {"actor": actor_id},
        )
        .mappings()
        .one_or_none()
    )
    roles = (
        frozenset(filter(None, str(subject["roles"] or "").split(",")))
        if subject
        else frozenset()
    )
    if (
        subject is None
        or subject["status"] != "active"
        or roles.isdisjoint({"admin", "data_manager"})
    ):
        raise ApiError(
            403, "catalog_store_access_changed", "任务发起账号的业务权限已变化。"
        )
    identity = (
        connection.execute(
            sa.text("""
        SELECT CAST(JSON_UNQUOTE(JSON_EXTRACT(p.evidence_payload_json,
                   '$.production_source.business_store_id')) AS UNSIGNED) AS store_id,
               t.report_source_scope_id
        FROM catalog_exports e
        LEFT JOIN catalog_export_payloads p ON p.export_id=e.id AND p.site_id=e.site_id
        LEFT JOIN fact_snapshot_tuples t
          ON t.id=e.fact_snapshot_tuple_id AND t.site_id=e.site_id
        WHERE e.site_id=:site AND e.id=:export
    """),
            {"site": site_id, "export": export_id},
        )
        .mappings()
        .one_or_none()
    )
    if identity is None:
        raise ApiError(404, "catalog_export_not_found", "任务来源不存在。")
    store_id = identity["store_id"]
    if store_id is None and identity["report_source_scope_id"] is not None:
        store_id = connection.scalar(
            sa.text(
                "SELECT store_id FROM store_report_scopes "
                "WHERE site_id=:site AND report_source_scope_id=:scope"
            ),
            {"site": site_id, "scope": identity["report_source_scope_id"]},
        )
    if store_id is None:
        store_id = connection.scalar(
            sa.text("SELECT store_id FROM store_legacy_defaults WHERE site_id=:site"),
            {"site": site_id},
        )
    if store_id is None:
        raise ApiError(
            403, "catalog_store_access_changed", "任务尚未确认可用店铺来源。"
        )
    actor = Principal(actor_id, "", "", roles, 0, b"")
    site = resolve_current_site_context(connection, actor)
    if site.site_id != site_id:
        raise ApiError(403, "catalog_store_access_changed", "任务站点已变化。")
    context = business_context(
        connection, site=site, principal=actor, store_id=int(store_id)
    )
    require_export_access(connection, context, export_id)
