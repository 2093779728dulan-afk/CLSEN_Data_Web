"""Resolve legacy source identities without introducing cross-store defaults."""

from typing import Any

import sqlalchemy as sa

from app.api.errors import ApiError


def legacy_report_scope(db: Any, site_id: int) -> int | None:
    legacy = db.scalar(
        sa.text("""
        SELECT r.report_source_scope_id
        FROM store_legacy_defaults d
        JOIN store_report_scopes r ON r.site_id=d.site_id AND r.store_id=d.store_id
        WHERE d.site_id=:site
    """),
        {"site": site_id},
    )
    if legacy is not None:
        return int(legacy)
    if db.scalar(
        sa.text("SELECT enabled FROM store_activation WHERE site_id=:site FOR SHARE"),
        {"site": site_id},
    ):
        return None
    rows = list(
        db.execute(
            sa.text(
                "SELECT id FROM report_source_scopes "
                "WHERE site_id=:site ORDER BY id LIMIT 2"
            ),
            {"site": site_id},
        ).scalars()
    )
    return int(rows[0]) if len(rows) == 1 else None


def validated_report_scope(db: Any, site_id: int, scope_id: int | None) -> int | None:
    if scope_id is None:
        legacy = legacy_report_scope(db, site_id)
        if legacy is None and (
            db.scalar(
                sa.text(
                    "SELECT enabled FROM store_activation WHERE site_id=:site FOR SHARE"
                ),
                {"site": site_id},
            )
            or db.scalar(
                sa.text(
                    "SELECT COUNT(*) FROM report_source_scopes WHERE site_id=:site"
                ),
                {"site": site_id},
            )
            > 1
        ):
            raise ApiError(
                409,
                "report_source_selection_required",
                "请明确选择已确认的店铺日报来源。",
            )
        return legacy
    actual = db.scalar(
        sa.text(
            "SELECT id FROM report_source_scopes WHERE site_id=:site AND id=:scope"
        ),
        {"site": site_id, "scope": scope_id},
    )
    if actual is None:
        raise ApiError(409, "report_source_invalid", "日报来源不存在或不属于当前站点。")
    return int(actual)
