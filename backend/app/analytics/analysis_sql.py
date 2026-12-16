"""Analysis projections reuse the catalog, scope and dedup joins verbatim."""

import sqlalchemy as sa

from app.analytics import style_sql
from app.parsers.rules import REPORT_RULES

ADDITIVE_FIELDS = (
    "sessions_b2b",
    "page_views_total",
    "page_views_b2b",
    "units_ordered_b2b",
    "total_order_items",
    "total_order_items_b2b",
)
SOURCE_FIELDS = tuple(
    field.target_name
    for field in REPORT_RULES["business_report"].fields
    if field.target_name not in {"ordered_product_sales", "ordered_product_sales_b2b"}
)
RETURN_SOURCE_FIELDS = tuple(
    field.target_name
    for field in REPORT_RULES["return_report"].fields
    if field.target_name
    not in {"order_id", "license_plate_number", "customer_comments"}
)

_SKU_FILTER = "AND (:selected_sku_id IS NULL OR sku_members.sku_id = :selected_sku_id)"
_extra = ",\n".join(f"SUM(report_rows.{key}) AS {key}" for key in ADDITIVE_FIELDS)
BUSINESS_DAILY_SQL = sa.text(
    style_sql.STYLE_DAILY_SQL.text.replace(
        "COUNT(*) AS business_fact_rows,", _extra + ", COUNT(*) AS business_fact_rows,"
    ).replace(
        "AND sku_members.style_id = :style_id",
        "AND sku_members.style_id = :style_id " + _SKU_FILTER,
    )
).bindparams(sa.bindparam("business_version_ids", expanding=True))


def return_reasons_sql(event_date: bool) -> sa.TextClause:
    source = (
        style_sql.STYLE_RETURN_DAILY_EVENT_DATE_SQL
        if event_date
        else style_sql.STYLE_RETURN_DAILY_REPORT_DATE_SQL
    ).text
    return sa.text(
        source.replace(
            "SUM(report_rows.quantity) AS returns,",
            "report_rows.reason, SUM(report_rows.quantity) AS returns,",
        ).replace(
            "AND members.style_id = :style_id",
            "AND members.style_id = :style_id AND (:selected_sku_id IS NULL "
            "OR members.sku_id = :selected_sku_id)",
        )
        + ", report_rows.reason"
    ).bindparams(sa.bindparam("return_version_ids", expanding=True))


_daily = style_sql.STYLE_DAILY_SQL.text
_from = _daily.index("    FROM product_catalog_sku_members")
_group = _daily.index("    GROUP BY")
OBSERVATIONS_SQL = sa.text(
    "SELECT sku_members.sku_id, datasets.report_date, source_keys.id AS source_key_id, "
    "published_versions.id AS version_id, "
    + ", ".join(f"report_rows.{field}" for field in SOURCE_FIELDS)
    + _daily[_from:_group].replace(
        "AND sku_members.style_id = :style_id",
        "AND sku_members.style_id = :style_id " + _SKU_FILTER,
    )
    + " ORDER BY datasets.report_date, sku_members.sku_id, source_keys.id "
    "LIMIT :row_limit OFFSET :row_offset"
).bindparams(sa.bindparam("business_version_ids", expanding=True))


def return_observations_sql(event_date: bool) -> sa.TextClause:
    source = (
        style_sql.STYLE_RETURN_DAILY_EVENT_DATE_SQL
        if event_date
        else style_sql.STYLE_RETURN_DAILY_REPORT_DATE_SQL
    ).text
    start, end = (
        source.index("FROM product_catalog_sku_members"),
        source.index("GROUP BY members.style_id"),
    )
    return sa.text(
        source[: source.index("SELECT members.style_id")]
        + "SELECT members.sku_id, datasets.report_date, "
        "source_keys.id AS source_key_id, published_versions.id AS version_id, "
        + ", ".join(f"report_rows.{key}" for key in RETURN_SOURCE_FIELDS)
        + " "
        + source[start:end].replace(
            "AND members.style_id = :style_id",
            "AND members.style_id = :style_id AND (:selected_sku_id IS NULL "
            "OR members.sku_id = :selected_sku_id)",
        )
        + " ORDER BY datasets.report_date, members.sku_id, source_keys.id "
        "LIMIT :row_limit OFFSET :row_offset"
    ).bindparams(sa.bindparam("return_version_ids", expanding=True))


def records_sql(report_type: str, event_date: bool) -> sa.TextClause:
    """Same approved mappings/dedup/field allowlist; batch selection before paging."""
    original = (
        OBSERVATIONS_SQL
        if report_type == "business_report"
        else return_observations_sql(event_date)
    )
    alias = "sku_members" if report_type == "business_report" else "members"
    sql = original.text.replace(
        f"AND {alias}.style_id = :style_id",
        f"AND (:all_styles OR {alias}.style_id IN :selected_style_ids)",
    ).replace(
        f"AND (:selected_sku_id IS NULL OR {alias}.sku_id = :selected_sku_id)",
        f"AND (:all_skus OR {alias}.sku_id IN :selected_sku_ids)",
    )
    return sa.text(sql).bindparams(
        sa.bindparam(
            "business_version_ids"
            if report_type == "business_report"
            else "return_version_ids",
            expanding=True,
        ),
        sa.bindparam("selected_style_ids", expanding=True),
        sa.bindparam("selected_sku_ids", expanding=True),
    )
