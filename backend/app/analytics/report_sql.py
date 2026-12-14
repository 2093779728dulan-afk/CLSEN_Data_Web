"""Batch calendar-window SQL reuses the existing identity and dedup joins."""

from typing import Any

import sqlalchemy as sa

from app.analytics import analysis_sql, style_sql
from app.analytics.report_models import ReportWindow, SalesReportQuery

STYLE_IDENTITIES_SQL = sa.text(
    style_sql.STYLE_IDENTITY_SQL.text.replace("AND styles.style_id = :style_id", "")
)
SKU_IDENTITIES_SQL = sa.text(
    style_sql.STYLE_VARIANTS_SQL.text.replace(
        "SELECT members.sku_id,", "SELECT members.style_id,members.sku_id,"
    )
    .replace("AND members.style_id = :style_id", "")
    .replace(
        "revisions.display_key_bytes",
        "revisions.display_key_bytes,EXISTS(SELECT 1 FROM product_catalog_mappings m "
        "WHERE m.catalog_version_id=members.catalog_version_id "
        "AND m.site_id=members.site_id "
        "AND m.sku_id=members.sku_id "
        "AND m.report_source_scope_id=:report_source_scope_id) AS has_mapping",
        1,
    )
)


def window_facts_sql(
    query: SalesReportQuery,
    windows: list[ReportWindow],
    *,
    returns: bool,
    unresolved: bool = False,
    daily: bool = False,
) -> tuple[sa.TextClause, dict[str, object]]:
    base = (
        analysis_sql.return_reasons_sql(query.return_basis == "event_date").text
        if returns
        else analysis_sql.BUSINESS_DAILY_SQL.text
    )
    if unresolved:
        base = (
            style_sql.SKU_UNRESOLVED_DAILY_SQL.text
            if query.return_basis == "event_date"
            else style_sql.STYLE_UNRESOLVED_REPORT_DATE_SQL.text.replace(
                "COUNT(*) AS unresolved_rows",
                "datasets.report_date AS metric_date,COUNT(*) AS unresolved_rows",
            ).replace(
                "GROUP BY sku_members.style_id, sku_members.sku_id",
                "GROUP BY sku_members.style_id, "
                "sku_members.sku_id,datasets.report_date",
            )
        )
    alias = "members" if returns and not unresolved else "sku_members"
    base = base.replace(f"AND {alias}.style_id = :style_id", "")
    extra = ""
    parameters: dict[str, object] = {"selected_sku_id": None}
    bindings: list[sa.BindParameter[Any]] = [
        sa.bindparam(
            "return_version_ids" if returns else "business_version_ids", expanding=True
        )
    ]
    for field in ("style_ids", "sku_ids"):
        ids = getattr(query, field)
        if ids:
            column = "style_id" if field == "style_ids" else "sku_id"
            extra += f" AND {alias}.{column} IN :{field} "
            bindings.append(sa.bindparam(field, expanding=True))
            parameters[field] = [int(value) for value in ids]
    base = base.replace(
        f"GROUP BY {alias}.style_id", extra + f"\nGROUP BY {alias}.style_id"
    )
    selections = []
    for index, window in enumerate(windows):
        selections.append(
            f"SELECT :window_{index} AS period_id,"
            f"CAST(:start_{index} AS DATE) AS from_date,"
            f"CAST(:end_{index} AS DATE) AS to_date"
        )
        parameters |= {
            f"window_{index}": window.period_id,
            f"start_{index}": window.from_date,
            f"end_{index}": window.to_date,
        }
    keys = (
        ("unresolved_rows",)
        if unresolved
        else ("returns", "return_fact_rows")
        if returns
        else ("units", "sessions", "business_fact_rows", *analysis_sql.ADDITIVE_FIELDS)
    )
    sums = ",".join(f"SUM(f.{key}) AS {key}" for key in keys)
    reason = ",f.reason" if returns and not unresolved else ""
    day = ",f.metric_date" if daily else ""
    sql = f"""SELECT w.period_id,f.style_id,f.sku_id{reason}{day},{sums}
        FROM ({base}) AS f JOIN ({" UNION ALL ".join(selections)}) AS w
          ON f.metric_date BETWEEN w.from_date AND w.to_date
        GROUP BY w.period_id,f.style_id,f.sku_id{reason}{day}"""
    return sa.text(sql).bindparams(*bindings), parameters
