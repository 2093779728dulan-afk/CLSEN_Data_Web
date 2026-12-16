"""Bounded notes over the same approved mappings and effective return dedup."""

import json
import os
from typing import Any, Literal

import sqlalchemy as sa

from app.analytics import analysis_sql
from app.analytics.analysis_repository import AnalysisRevisionConflict
from app.analytics.analysis_service import REASON_LABELS, snapshot_digest
from app.analytics.return_comments import (
    DETAIL_BYTES,
    PREVIEW_BYTES,
    REDACTION_PATTERNS,
    CommentCounts,
    CommentGroup,
    CommentItem,
    ReturnCommentsQuery,
    ReturnCommentsResponse,
    clip_utf8,
    pack_items,
    wire_size,
)
from app.analytics.style_repository import (
    CatalogSkuNotFound,
    CatalogStyleNotFound,
    MySqlStyleAnalyticsRepository,
    _platform_execute,
    _validate_range,
)


def filtered_comment_expression() -> str:
    text = "COALESCE(report_rows.customer_comments,'')"
    for i in range(len(REDACTION_PATTERNS)):
        text = f"REGEXP_REPLACE({text},:redact_{i},'[redacted]')"
    return text


def comments_sql(
    event_date: bool, view: Literal["counts", "groups", "previews", "detail"]
) -> sa.TextClause:
    source = analysis_sql.records_sql("return_report", event_date).text
    select = source.index("SELECT members.sku_id, datasets.report_date")
    start = source.index("FROM product_catalog_sku_members", select)
    tail = source[start : source.rindex(" ORDER BY")]
    # Catalog identity, period, latest publications and dedup are unchanged.
    tail += " AND members.sku_id IN :eligible_sku_ids "
    tail += " AND (:filter_reason = 0 OR report_rows.reason <=> :reason_code) "
    nonempty = "CHAR_LENGTH(TRIM(COALESCE(report_rows.customer_comments,''))) > 0"
    counts = (
        "COUNT(*) AS valid_records, "
        "COALESCE(SUM(report_rows.quantity),0) AS return_units, "
        f"COALESCE(SUM({nonempty}),0) AS with_comment_records, "
        f"COALESCE(SUM(CASE WHEN {nonempty} THEN report_rows.quantity ELSE 0 END),0) "
        "AS with_comment_units"
    )
    if view == "counts":
        projection, ending = counts, ""
    elif view == "groups":
        projection = "members.sku_id, report_rows.reason AS reason_code, " + counts
        ending = (
            " GROUP BY members.sku_id,report_rows.reason "
            "ORDER BY return_units DESC,members.sku_id,report_rows.reason LIMIT 21"
        )
    else:
        text = filtered_comment_expression().replace(
            "report_rows.customer_comments", "note_text_rows.customer_comments"
        )
        chars = 300 if view == "previews" else 2048
        projection = (
            "members.sku_id,datasets.report_date,source_keys.id AS source_key_id, "
            "published_versions.id AS version_id,report_rows.reason AS reason_code, "
            "report_rows.quantity, source_keys.source_row_id "
        )
        tail += f" AND {nonempty} "
        if view == "detail":
            tail += " AND source_keys.id=:source_key_id "
            ending = " LIMIT 1"
        else:
            ending = " ORDER BY source_keys.id LIMIT :row_limit OFFSET :row_offset"
    if view in {"counts", "groups"}:
        statement = source[:select] + "SELECT " + projection + " " + tail + ending
    else:
        # LIMIT in this derived table prevents merge: identify at most 21 rows
        # before evaluating long-text filtering, without materializing raw notes.
        page = "SELECT " + projection + " " + tail + ending
        fields = "sku_id,report_date,source_key_id,version_id,reason_code,quantity"
        statement = (
            source[:select]
            + "SELECT "
            + ",".join("note_page." + name for name in fields.split(","))
            + f",SUBSTRING({text},:text_offset+1,{chars}) AS comment_text,"
            + f"CHAR_LENGTH({text}) AS total_chars FROM ({page}) AS note_page "
            + "JOIN return_report_rows AS note_text_rows "
            + "ON note_text_rows.version_id=note_page.version_id "
            + "AND note_text_rows.version_row_id=note_page.source_row_id "
            + "ORDER BY note_page.source_key_id"
        )
    return sa.text(statement).bindparams(
        sa.bindparam("return_version_ids", expanding=True),
        sa.bindparam("selected_style_ids", expanding=True),
        sa.bindparam("selected_sku_ids", expanding=True),
        sa.bindparam("eligible_sku_ids", expanding=True),
    )


def _counts(row: Any) -> dict[str, int]:
    keys = (
        "valid_records",
        "return_units",
        "with_comment_records",
        "with_comment_units",
    )
    values = {key: int(row[key]) for key in keys}
    return values | {
        "without_comment_records": values["valid_records"]
        - values["with_comment_records"]
    }


class MySqlReturnCommentsRepository(MySqlStyleAnalyticsRepository):
    def read(
        self,
        *,
        site_id: int,
        site_code: str,
        query: ReturnCommentsQuery,
        principal_binding: str,
        can_read_text: bool,
    ) -> ReturnCommentsResponse:
        _validate_range(query.from_date, query.to_date)
        if query.view != "summary" and not can_read_text:
            raise PermissionError("Comment text requires admin or data_manager")
        connection = self._begin()
        try:
            context = self._resolve(
                connection,
                site_id=site_id,
                from_date=query.from_date,
                to_date=query.to_date,
                catalog_version_id=None,
                fact_basis="current",
                return_basis=query.return_basis,
            )
            review: dict[str, Any] = {"state": "not_checked", "blocked_keys": []}
            if os.getenv("APP_CATALOG_PRODUCTION_SOURCES_ENABLED") == "true":
                from app.catalog.platform_evidence import catalog_platform_review

                review = catalog_platform_review(
                    connection,
                    site_id=site_id,
                    catalog_version_id=context.catalog_version_id,
                    scope_id=context.report_source_scope_id,
                    style_id=None,
                )
                connection.info["platform_conflicts_json"] = json.dumps(
                    review.get("blocked_keys", [])
                )
            params: dict[str, Any] = self._parameters(
                context, query.from_date, query.to_date
            ) | {
                "selected_style_ids": [int(v) for v in query.style_ids],
                "selected_sku_ids": [int(v) for v in query.sku_ids],
                "all_styles": not query.style_ids,
                "all_skus": not query.sku_ids,
                "filter_reason": query.filter_reason,
                "reason_code": query.reason_code,
                "text_offset": query.text_offset,
                "source_key_id": query.source_key_id,
                "row_limit": query.page_size + 1,
                "row_offset": query.offset,
            }
            if query.style_ids:
                found = set(
                    connection.scalars(
                        sa.text(
                            "SELECT style_id FROM product_catalog_style_members "
                            "WHERE site_id=:site_id "
                            "AND catalog_version_id=:catalog_version_id "
                            "AND style_id IN :selected_style_ids"
                        ).bindparams(
                            sa.bindparam("selected_style_ids", expanding=True)
                        ),
                        params,
                    )
                )
                if found != set(params["selected_style_ids"]):
                    raise CatalogStyleNotFound()
            identities = (
                connection.execute(
                    sa.text("""
                SELECT m.sku_id,m.style_id,r.standard_color,r.standard_size,
                       r.status AS sku_status,
                       s.style_code,s.status AS style_status,
                       EXISTS(SELECT 1 FROM product_catalog_mappings AS p
                         WHERE p.site_id=m.site_id
                         AND p.catalog_version_id=m.catalog_version_id
                         AND p.report_source_scope_id=:report_source_scope_id
                         AND p.sku_id=m.sku_id) AS mapped
                FROM product_catalog_sku_members AS m
                JOIN product_sku_revisions AS r ON r.id=m.sku_revision_id
                  AND r.site_id=m.site_id AND r.sku_id=m.sku_id
                JOIN product_catalog_style_members AS sm ON sm.site_id=m.site_id
                  AND sm.catalog_version_id=m.catalog_version_id
                  AND sm.style_id=m.style_id
                JOIN product_style_revisions AS s ON s.id=sm.style_revision_id
                  AND s.site_id=m.site_id AND s.style_id=m.style_id
                WHERE m.site_id=:site_id AND m.catalog_version_id=:catalog_version_id
                  AND (:all_styles OR m.style_id IN :selected_style_ids)
                  AND (:all_skus OR m.sku_id IN :selected_sku_ids)
            """).bindparams(
                        sa.bindparam("selected_style_ids", expanding=True),
                        sa.bindparam("selected_sku_ids", expanding=True),
                    ),
                    params,
                )
                .mappings()
                .all()
            )
            by_sku = {int(row["sku_id"]): row for row in identities}
            if query.sku_ids and set(map(int, query.sku_ids)) != set(by_sku):
                raise CatalogSkuNotFound()
            # The report's include_inactive controls ranking eligibility only;
            # its selected-period totals still include selected inactive objects.
            # Preserve that same fact scope for note coverage and explicit IDs.
            eligible = identities
            params["eligible_sku_ids"] = [int(row["sku_id"]) for row in eligible]
            members = [member.model_dump(mode="json") for member in context.all_members]
            selection = query.model_dump(
                mode="json",
                exclude={
                    "view",
                    "page",
                    "offset",
                    "source_key_id",
                    "text_offset",
                    "expected_snapshot",
                    "read_reference",
                },
            )
            snapshot = snapshot_digest(
                {
                    "schema": "clsen-return-comments-v1",
                    "principal": principal_binding,
                    "site": site_id,
                    "scope": context.report_source_scope_id,
                    "catalog": context.catalog_version_id,
                    "dedup": context.return_dedup_snapshot_id,
                    "config": context.site_config_version_id,
                    "members": members,
                    "selection": selection,
                    "platform": review,
                    "can_read_text": can_read_text,
                    "redaction": "pattern-v1",
                }
            )
            if (
                query.expected_snapshot is not None
                and query.expected_snapshot != snapshot
            ):
                raise AnalysisRevisionConflict()
            result = ReturnCommentsResponse(
                site_id=str(site_id),
                site_code=site_code,
                report_source_scope_id=str(context.report_source_scope_id),
                query=query,
                snapshot=snapshot,
                can_read_text=can_read_text,
                summary=CommentCounts(
                    valid_records=0,
                    return_units=0,
                    with_comment_records=0,
                    with_comment_units=0,
                    without_comment_records=0,
                )
                if query.view == "summary"
                else None,
                source_versions={
                    "catalog_version_id": str(context.catalog_version_id),
                    "catalog_version": str(context.catalog_version),
                    "return_dedup_snapshot_id": str(context.return_dedup_snapshot_id),
                    "site_config_version_id": str(context.site_config_version_id),
                    "publication_members_digest": snapshot_digest({"members": members}),
                    "reporting_timezone": context.reporting_timezone,
                    "consistent_as_of": context.consistent_as_of.isoformat(),
                    "fact_cutoff_at": context.fact_cutoff_at.isoformat(),
                    "fact_basis": "current",
                },
                missing_return_dates=[
                    m.report_date
                    for m in context.all_members
                    if m.report_type == "return_report"
                    and m.report_status != "published"
                    and query.from_date <= m.report_date <= query.to_date
                ],
                unmapped_sku_count=sum(not row["mapped"] for row in eligible),
                platform_identity_state=review["state"],
                limitations=[
                    "Only approved mapped and effective deduplicated return records; "
                    "unresolved records are excluded.",
                    "Note count is not customer count; "
                    "missing notes do not establish a reason.",
                    "Pattern filtering covers recognizable email, phone and order "
                    "numbers, not all personal information.",
                ]
                + (
                    ["Event-date return completeness is indeterminate."]
                    if query.return_basis == "event_date"
                    else []
                ),
            )
            event = query.return_basis == "event_date"
            if query.view == "summary":
                counts = (
                    _platform_execute(connection, comments_sql(event, "counts"), params)
                    .mappings()
                    .one()
                )
                result.summary = CommentCounts(**_counts(counts))
                groups = (
                    _platform_execute(connection, comments_sql(event, "groups"), params)
                    .mappings()
                    .all()
                )
                result.groups = [
                    CommentGroup(
                        sku_id=str(r["sku_id"]),
                        reason_code=r["reason_code"],
                        **_counts(r),
                    )
                    for r in groups[:20]
                ]
                result.groups_truncated = len(groups) > 20
            else:
                for i, pattern in enumerate(REDACTION_PATTERNS):
                    params[f"redact_{i}"] = pattern
                rows = (
                    _platform_execute(
                        connection, comments_sql(event, query.view), params
                    )
                    .mappings()
                    .all()
                )
                if query.view == "detail" and (
                    not rows or query.text_offset > rows[0]["total_chars"]
                ):
                    raise CatalogSkuNotFound()
                items = []
                for row in rows[: query.page_size if query.view == "previews" else 1]:
                    identity = by_sku[int(row["sku_id"])]
                    text = clip_utf8(row["comment_text"], 8192)
                    end = query.text_offset + len(text)
                    items.append(
                        CommentItem(
                            source_key_id=str(row["source_key_id"]),
                            version_id=str(row["version_id"]),
                            report_date=row["report_date"],
                            style_id=str(identity["style_id"]),
                            style_code=identity["style_code"],
                            sku_id=str(row["sku_id"]),
                            standard_color=identity["standard_color"],
                            standard_size=identity["standard_size"],
                            reason_code=row["reason_code"],
                            reason_label=REASON_LABELS.get(
                                row["reason_code"], row["reason_code"] or "未填写"
                            ),
                            quantity=int(row["quantity"]),
                            text=text,
                            text_offset=query.text_offset,
                            total_chars=int(row["total_chars"]),
                            text_truncated=end < row["total_chars"],
                            next_text_offset=end if end < row["total_chars"] else None,
                        )
                    )
                if query.view == "previews":
                    result = pack_items(result, items, more=len(rows) > query.page_size)
                else:
                    result.items = items
            limit = DETAIL_BYTES if query.view == "detail" else PREVIEW_BYTES
            if wire_size(result) > limit:
                raise ValueError("response_too_large")
            connection.commit()
            return result
        except BaseException:
            connection.rollback()
            raise
        finally:
            connection.info.pop("platform_conflicts_json", None)
            connection.close()
