"""Ownership checks shared by report paths, including downloads and naked IDs.

The selection comes from the existing authenticated business context. These
queries read identity metadata only; listing/date queries must still filter
their facts explicitly rather than relying on a path check.
"""

from typing import Any, Literal

import sqlalchemy as sa

from app.api.errors import ApiError
from app.report_scope import legacy_report_scope
from app.site_context import CurrentSiteContext

ReportResource = Literal["dataset", "version", "batch", "validation"]
_DATASET_OWNER = """
    SELECT d.site_id,
           COALESCE(d.report_source_scope_id,a.report_source_scope_id) AS scope_id
    FROM daily_datasets d
    LEFT JOIN report_dataset_scope_assignments a
      ON a.dataset_id=d.id AND a.site_id=d.site_id
"""
_OWNERS = {
    "dataset": _DATASET_OWNER + " WHERE d.id=:identity",
    "version": _DATASET_OWNER
    + " JOIN dataset_versions v ON v.dataset_id=d.id WHERE v.id=:identity",
    "batch": "SELECT site_id,report_source_scope_id AS scope_id "
    "FROM import_batches WHERE id=:identity",
    "validation": _DATASET_OWNER + " JOIN dataset_versions v ON v.dataset_id=d.id "
    "JOIN validation_runs r ON r.version_id=v.id WHERE r.id=:identity",
}


def dataset_scope_predicate(alias: str, context: CurrentSiteContext | None) -> str:
    if context is None:
        # Compatibility for existing internal query callers. Public routes pass
        # an authenticated report context; None never comes from request input.
        return "TRUE"
    return f"""({alias}.site_id=:report_site_id AND
        COALESCE({alias}.report_source_scope_id, (
            SELECT _report_scope.report_source_scope_id
            FROM report_dataset_scope_assignments _report_scope
            WHERE _report_scope.dataset_id={alias}.id
              AND _report_scope.site_id={alias}.site_id
        )) <=> :report_scope_id)"""


def batch_scope_predicate(alias: str, context: CurrentSiteContext | None) -> str:
    if context is None:
        return "TRUE"
    return f"""({alias}.site_id=:report_site_id AND
        COALESCE({alias}.report_source_scope_id,:report_legacy_scope_id)
          <=> :report_scope_id)"""


def report_scope_parameters(
    context: CurrentSiteContext | None,
) -> dict[str, int | None]:
    if context is None:
        return {}
    return {
        "report_site_id": context.site_id,
        "report_scope_id": context.report_source_scope_id,
        "report_legacy_scope_id": context.legacy_report_source_scope_id,
    }


def require_report_resource(
    db: Any,
    context: CurrentSiteContext,
    kind: ReportResource,
    identity: int,
) -> None:
    row = (
        db.execute(sa.text(_OWNERS[kind]), {"identity": identity})
        .mappings()
        .one_or_none()
    )
    if row is None or int(row["site_id"]) != context.site_id:
        raise ApiError(404, "report_resource_not_found", "所选店铺下未找到该报表资料。")
    scope = row["scope_id"]
    if scope is None and kind == "batch":
        scope = legacy_report_scope(db, context.site_id)
    if scope != context.report_source_scope_id:
        raise ApiError(403, "report_store_forbidden", "该报表资料不属于所选店铺来源。")
