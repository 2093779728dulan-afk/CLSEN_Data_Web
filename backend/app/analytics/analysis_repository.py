# ruff: noqa: RUF001 -- Chinese fact-quality warnings.
"""Read-only analysis in one existing catalog/return repeatable-read snapshot."""

import json
import os
from datetime import date, datetime, timedelta
from typing import Any, Literal

import sqlalchemy as sa

from app.analytics import analysis_sql, style_sql
from app.analytics.analysis_models import (
    AnalysisDimension,
    AnalysisPeriod,
    AnalysisVariant,
    Grain,
    ReportObservation,
    SalesAnalysisResponse,
    SalesRecordsResponse,
    SalesSourceRecord,
)
from app.analytics.analysis_service import (
    REASON_LABELS,
    aggregate_period,
    group_reasons,
    period_groups,
    period_start,
    quantity_metrics,
    snapshot_digest,
)
from app.analytics.style_models import FactBasis, ReturnBasis, SourceReportCoverage
from app.analytics.style_repository import (
    AnalyticsDateRangeInvalid,
    CatalogSkuNotFound,
    CatalogStyleNotFound,
    MySqlStyleAnalyticsRepository,
    StyleAnalyticsError,
    _default_permissions,
    _platform_execute,
    _platform_result,
    _utc,
    _validate_range,
)


class AnalysisSkuNotFound(StyleAnalyticsError):
    code = "analytics_sku_not_found"


class AnalysisRevisionConflict(StyleAnalyticsError):
    code = "analytics_revision_conflict"


class MySqlSalesAnalysisRepository(MySqlStyleAnalyticsRepository):
    def records(
        self,
        *,
        site_id: int,
        site_code: str,
        from_date: date,
        to_date: date,
        style_ids: tuple[int, ...] = (),
        sku_ids: tuple[int, ...] = (),
        catalog_version_id: int | None = None,
        fact_basis: FactBasis = "current",
        return_basis: ReturnBasis = "event_date",
        report_type: Literal["business_report", "return_report"] = "business_report",
        page: int = 1,
        page_size: int = 50,
        expected_snapshot: str | None = None,
        principal_binding: str = "",
    ) -> SalesRecordsResponse:
        _validate_range(from_date, to_date)
        for ids in (style_ids, sku_ids):
            if (
                len(ids) > 50
                or len(set(ids)) != len(ids)
                or any(value < 1 for value in ids)
            ):
                raise AnalyticsDateRangeInvalid()
        if page < 1 or not 1 <= page_size <= 100:
            raise AnalyticsDateRangeInvalid()
        if page > 1 and expected_snapshot is None:
            raise AnalysisRevisionConflict()
        connection = self._begin()
        try:
            context = self._resolve(
                connection,
                site_id=site_id,
                from_date=from_date,
                to_date=to_date,
                catalog_version_id=catalog_version_id,
                fact_basis=fact_basis,
                return_basis=return_basis,
            )
            review: dict[str, Any] = {"state": "not_checked", "blocked_keys": []}
            if (
                os.getenv("APP_CATALOG_PRODUCTION_SOURCES_ENABLED") == "true"
                and fact_basis == "current"
            ):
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
            params = self._parameters(context, from_date, to_date) | {
                "selected_style_ids": list(style_ids),
                "selected_sku_ids": list(sku_ids),
                "all_styles": not style_ids,
                "all_skus": not sku_ids,
                "row_limit": page_size + 1,
                "row_offset": (page - 1) * page_size,
            }
            if style_ids:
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
                if found != set(style_ids):
                    raise CatalogStyleNotFound()
            identities = (
                connection.execute(
                    sa.text("""
                SELECT members.sku_id, members.style_id, styles.style_code,
                       revisions.standard_color, revisions.standard_size,
                       EXISTS(SELECT 1 FROM product_catalog_mappings AS mappings
                              WHERE mappings.site_id=members.site_id
                                AND mappings.catalog_version_id
                                    =members.catalog_version_id
                                AND mappings.report_source_scope_id
                                    =:report_source_scope_id
                                AND mappings.sku_id=members.sku_id) AS mapped
                FROM product_catalog_sku_members AS members
                JOIN product_sku_revisions AS revisions
                     ON revisions.id=members.sku_revision_id
                     AND revisions.site_id=members.site_id
                     AND revisions.sku_id=members.sku_id
                JOIN product_catalog_style_members AS sm ON sm.site_id=members.site_id
                     AND sm.catalog_version_id=members.catalog_version_id
                     AND sm.style_id=members.style_id
                JOIN product_style_revisions AS styles ON styles.id=sm.style_revision_id
                     AND styles.site_id=members.site_id
                     AND styles.style_id=members.style_id
                WHERE members.site_id=:site_id
                  AND members.catalog_version_id=:catalog_version_id
                  AND (:all_styles OR members.style_id IN :selected_style_ids)
                  AND (:all_skus OR members.sku_id IN :selected_sku_ids)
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
            if sku_ids and set(sku_ids) != set(by_sku):
                raise CatalogSkuNotFound()
            snapshot = snapshot_digest(
                {
                    "schema": "clsen-sales-records-v1",
                    "principal": principal_binding,
                    "site": site_id,
                    "scope": context.report_source_scope_id,
                    "catalog": context.catalog_version_id,
                    "dedup": context.return_dedup_snapshot_id,
                    "config": context.site_config_version_id,
                    "fact_basis": fact_basis,
                    "members": [
                        member.model_dump(mode="json") for member in context.all_members
                    ],
                    "from": from_date,
                    "to": to_date,
                    "return_basis": return_basis,
                    "styles": sorted(style_ids),
                    "skus": sorted(sku_ids),
                    "report_type": report_type,
                    "page_size": page_size,
                    "platform": review,
                }
            )
            if expected_snapshot is not None and snapshot != expected_snapshot:
                raise AnalysisRevisionConflict()
            rows = (
                _platform_execute(
                    connection,
                    analysis_sql.records_sql(report_type, return_basis == "event_date"),
                    params,
                )
                .mappings()
                .all()
            )
            fields = (
                analysis_sql.SOURCE_FIELDS
                if report_type == "business_report"
                else analysis_sql.RETURN_SOURCE_FIELDS
            )
            observations = []
            for row in rows[:page_size]:
                identity = by_sku[int(row["sku_id"])]
                values = {
                    key: _utc(row[key]).isoformat()
                    if isinstance(row[key], datetime)
                    else row[key]
                    if isinstance(row[key], (str, int)) or row[key] is None
                    else str(row[key])
                    for key in fields
                }
                reason = values.get("reason")
                observations.append(
                    SalesSourceRecord(
                        report_type=report_type,
                        report_date=row["report_date"],
                        sku_id=str(row["sku_id"]),
                        source_key_id=str(row["source_key_id"]),
                        version_id=str(row["version_id"]),
                        values=values,
                        style_id=str(identity["style_id"]),
                        style_code=identity["style_code"],
                        standard_color=identity["standard_color"],
                        standard_size=identity["standard_size"],
                        reason_label=REASON_LABELS.get(str(reason), str(reason))
                        if reason
                        else "未填写"
                        if report_type == "return_report"
                        else None,
                    )
                )
            contributing_dates = tuple(item.report_date for item in observations)
            has_more = len(rows) > page_size
            result = SalesRecordsResponse(
                site_id=str(site_id),
                site_code=site_code,
                report_source_scope_id=str(context.report_source_scope_id),
                report_type=report_type,
                style_ids=[str(value) for value in style_ids],
                sku_ids=[str(value) for value in sku_ids],
                observations=observations,
                source_report_coverage=SourceReportCoverage(
                    coverage_from=from_date,
                    coverage_to=to_date,
                    days=[
                        member
                        for member in context.all_members
                        if from_date <= member.report_date <= to_date
                    ],
                    contributing_report_date_from=min(contributing_dates)
                    if contributing_dates
                    else None,
                    contributing_report_date_to=max(contributing_dates)
                    if contributing_dates
                    else None,
                ),
                provenance=self._provenance(
                    context,
                    trend_metric=None,
                    from_date=from_date,
                    to_date=to_date,
                    return_basis=return_basis,
                    contributing_dates=contributing_dates,
                ),
                snapshot=snapshot,
                unmapped_sku_count=sum(not row["mapped"] for row in identities),
                platform_identity_state=review["state"],
                page=page,
                page_size=page_size,
                has_more=has_more,
                next_page=page + 1 if has_more else None,
            )
            connection.commit()
            return result
        except BaseException:
            connection.rollback()
            raise
        finally:
            connection.info.pop("platform_conflicts_json", None)
            connection.close()

    def analysis(
        self,
        *,
        site_id: int,
        site_code: str,
        currency: str,
        style_id: int,
        from_date: date,
        to_date: date,
        sku_id: int | None = None,
        grain: Grain = "week",
        dimension: AnalysisDimension = "total",
        catalog_version_id: int | None = None,
        fact_basis: FactBasis = "current",
        return_basis: ReturnBasis = "event_date",
        include_source_fields: bool = False,
        report_type: Literal["business_report", "return_report"] = "business_report",
        page: int = 1,
        page_size: int = 50,
        expected_snapshot: str | None = None,
        principal_binding: str = "",
    ) -> SalesAnalysisResponse:
        _validate_range(from_date, to_date)
        if page > 1 and (not include_source_fields or expected_snapshot is None):
            raise AnalysisRevisionConflict()
        connection = self._begin()
        try:
            context = self._resolve(
                connection,
                site_id=site_id,
                from_date=from_date,
                to_date=to_date,
                catalog_version_id=catalog_version_id,
                fact_basis=fact_basis,
                return_basis=return_basis,
            )
            review: dict[str, Any] = {
                "state": "not_checked",
                "message": "未执行平台身份核对。",
                "blocked_keys": [],
            }
            if (
                os.getenv("APP_CATALOG_PRODUCTION_SOURCES_ENABLED") == "true"
                and fact_basis == "current"
            ):
                from app.catalog.platform_evidence import catalog_platform_review

                review = catalog_platform_review(
                    connection,
                    site_id=site_id,
                    catalog_version_id=context.catalog_version_id,
                    scope_id=context.report_source_scope_id,
                    style_id=style_id,
                )
                connection.info["platform_conflicts_json"] = json.dumps(
                    review.get("blocked_keys", [])
                )
            parameters = self._parameters(context, from_date, to_date) | {
                "style_id": style_id,
                "selected_sku_id": sku_id,
                "row_limit": page_size + 1,
                "row_offset": (page - 1) * page_size,
            }
            identity = (
                _platform_execute(connection, style_sql.STYLE_IDENTITY_SQL, parameters)
                .mappings()
                .one_or_none()
            )
            if identity is None:
                raise CatalogStyleNotFound()
            variants = (
                _platform_execute(connection, style_sql.STYLE_VARIANTS_SQL, parameters)
                .mappings()
                .all()
            )
            if sku_id is not None:
                variants = [row for row in variants if int(row["sku_id"]) == sku_id]
                if not variants:
                    raise AnalysisSkuNotFound()
            digest = snapshot_digest(
                {
                    "schema": "clsen-sales-analysis-v1",
                    "site": site_id,
                    "scope": context.report_source_scope_id,
                    "principal": principal_binding,
                    "catalog": context.catalog_version_id,
                    "dedup": context.return_dedup_snapshot_id,
                    "config": context.site_config_version_id,
                    "members": [m.model_dump(mode="json") for m in context.all_members],
                    "fact_basis": fact_basis,
                    "style": style_id,
                    "sku": sku_id,
                    "from": from_date,
                    "to": to_date,
                    "return_basis": return_basis,
                    "grain": grain,
                    "dimension": dimension,
                    "source_fields": include_source_fields,
                    "report_type": report_type,
                    "page_size": page_size,
                    "platform_review": review,
                }
            )
            if expected_snapshot is not None and expected_snapshot != digest:
                raise AnalysisRevisionConflict()
            business = (
                _platform_execute(
                    connection, analysis_sql.BUSINESS_DAILY_SQL, parameters
                )
                .mappings()
                .all()
            )
            returns = (
                _platform_execute(
                    connection,
                    analysis_sql.return_reasons_sql(return_basis == "event_date"),
                    parameters,
                )
                .mappings()
                .all()
            )
            _, unresolved = self._style_unresolved(
                connection, parameters=parameters, return_basis=return_basis
            )
            selected_ids = {int(v["sku_id"]) for v in variants}
            unresolved_count = sum(
                count for key, count in unresolved.items() if key in selected_ids
            )
            card = self._compose_card(
                context=context,
                identity_row=identity,
                variant_rows=variants,
                aliases=self._aliases(connection, parameters),
                business_rows=business,
                return_rows=returns,
                from_date=from_date,
                to_date=to_date,
                metric="units",
                dimension="total",
                color_key=None,
                requested_series=None,
                return_basis=return_basis,
                business_coverage=self._coverage_facts(
                    context.all_members, "business_report", from_date, to_date
                ),
                return_coverage=self._coverage_facts(
                    context.all_members, "return_report", from_date, to_date
                ),
                unresolved_by_sku=unresolved,
                permissions=_default_permissions(),
            )

            quantity_variants = [
                AnalysisVariant(
                    **{
                        key: getattr(variant, key)
                        for key in (
                            "sku_id",
                            "standard_color",
                            "standard_size",
                            "internal_display_sku",
                            "status",
                            "seller_sku_aliases",
                        )
                    },
                    metrics=quantity_metrics(variant.metrics),
                )
                for variant in card.variants
            ]

            def aggregate(start: date, end: date) -> AnalysisPeriod:
                period = aggregate_period(
                    start,
                    end,
                    business,
                    returns,
                    context.all_members,
                    return_basis,
                    unresolved_count,
                    identity_complete=bool(quantity_variants)
                    and all(
                        variant.seller_sku_aliases for variant in quantity_variants
                    ),
                )
                period.groups = period_groups(
                    period,
                    dimension,
                    quantity_variants,
                    business,
                    returns,
                    context.all_members,
                    return_basis,
                    unresolved,
                )
                return period

            periods = []
            start = from_date
            while start <= to_date:
                end = start
                while end < to_date and period_start(
                    end + timedelta(days=1), grain
                ) == period_start(start, grain):
                    end += timedelta(days=1)
                periods.append(aggregate(start, end))
                start = end + timedelta(days=1)
            reasons = group_reasons(returns)
            summary = aggregate(from_date, to_date)
            reason_total = sum(item.quantity for item in reasons)
            if (
                summary.metrics.returns.value is not None
                and reason_total != summary.metrics.returns.value
            ):
                raise StyleAnalyticsError()
            observations = []
            has_more = False
            if include_source_fields:
                clause = (
                    analysis_sql.OBSERVATIONS_SQL
                    if report_type == "business_report"
                    else analysis_sql.return_observations_sql(
                        return_basis == "event_date"
                    )
                )
                fields = (
                    analysis_sql.SOURCE_FIELDS
                    if report_type == "business_report"
                    else analysis_sql.RETURN_SOURCE_FIELDS
                )
                source_rows = (
                    _platform_execute(connection, clause, parameters).mappings().all()
                )
                has_more = len(source_rows) > page_size
                for row in source_rows[:page_size]:
                    values: dict[str, str | int | None] = {}
                    for key in fields:
                        value = row[key]
                        values[key] = (
                            _utc(value).isoformat()
                            if isinstance(value, datetime)
                            else (
                                value
                                if isinstance(value, (str, int)) or value is None
                                else str(value)
                            )
                        )
                    observations.append(
                        ReportObservation(
                            report_type=report_type,
                            report_date=row["report_date"],
                            sku_id=str(row["sku_id"]),
                            source_key_id=str(row["source_key_id"]),
                            version_id=str(row["version_id"]),
                            values=values,
                        )
                    )
            result = SalesAnalysisResponse(
                site_id=str(site_id),
                site_code=site_code,
                report_source_scope_id=str(context.report_source_scope_id),
                style=card.style,
                variants=quantity_variants,
                selected_sku_id=str(sku_id) if sku_id is not None else None,
                grain=grain,
                dimension=dimension,
                snapshot=digest,
                summary=summary,
                periods=periods,
                return_reasons=reasons,
                reason_quantity_total=reason_total,
                unresolved_return_rows=unresolved_count,
                source_report_coverage=card.source_report_coverage,
                provenance=card.provenance,
                permissions=card.permissions,
                platform_identity_review=_platform_result(
                    self, connection, context, review, from_date, to_date, return_basis
                )
                | {"metric_scope": "site"},
                observations=observations,
                page=page,
                page_size=page_size,
                has_more=has_more,
                next_page=page + 1 if has_more else None,
                warnings=[
                    "退货原因占比以已观测且有效去重退货件数为分母，不是销售批次最终退货率。",
                    "事件日期退货覆盖不能由报表日期齐全推定；缺报与待核按质量字段解释。",
                    "知识库对应关系需核对其canonical身份与本来源scope；名称相同不代表已关联。",
                    "平台身份待核计数属于站点范围；style的规格数量属于完整款式，variants及指标按本次选择。",
                ],
            )
            connection.commit()
            return result
        except BaseException:
            connection.rollback()
            raise
        finally:
            connection.info.pop("platform_conflicts_json", None)
            connection.close()
