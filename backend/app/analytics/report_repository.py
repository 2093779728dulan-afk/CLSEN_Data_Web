# ruff: noqa: RUF001 -- Chinese report guidance.
"""Availability and period reports over existing publication rules."""

import json
import os
from collections import defaultdict
from datetime import UTC, date, timedelta
from time import perf_counter
from typing import Any, Literal, cast
from zoneinfo import ZoneInfo

import sqlalchemy as sa

from app.analytics import report_sql
from app.analytics.analysis_repository import (
    AnalysisRevisionConflict,
    AnalysisSkuNotFound,
)
from app.analytics.analysis_service import aggregate_totals, snapshot_digest
from app.analytics.readiness import read_readiness
from app.analytics.report_models import (
    PeriodCoverage,
    QuantityRanking,
    ReportCalendarDay,
    ReportEntity,
    ReportPeriod,
    ReportProvenance,
    ReportRankingItem,
    SalesReportCalendarResponse,
    SalesReportQualityResponse,
    SalesReportQuery,
    SalesReportRankingResponse,
    SalesReportResponse,
    SalesReportSourcesResponse,
)
from app.analytics.report_service import (
    breakdown_windows,
    compare_periods,
    comparison_windows,
    quantity_ranking,
    report_facts,
    report_windows,
    return_sales_ratio,
)
from app.analytics.style_models import PublicationRefs
from app.analytics.style_repository import (
    CatalogStyleNotFound,
    MySqlStyleAnalyticsRepository,
    StyleAnalyticsError,
    _platform_execute,
    _platform_result,
)
from app.imports.types import ReportType


class ReportRangeError(ValueError):
    pass


class MySqlSalesReportRepository(MySqlStyleAnalyticsRepository):
    def availability(
        self,
        *,
        site_id: int,
        site_code: str,
        reporting_timezone: str,
        from_date: date,
        to_date: date,
        principal_binding: str,
        page: int = 1,
        page_size: int = 60,
        expected_snapshot: str | None = None,
    ) -> dict[str, Any]:
        if page > 1 and expected_snapshot is None:
            raise AnalysisRevisionConflict()
        connection = self._begin()
        try:
            queried = connection.scalar(sa.text("SELECT UTC_TIMESTAMP(6)"))
            readiness = read_readiness(
                connection, site_id, self._report_source_scope_id
            )
            scopes = (
                connection.execute(
                    sa.text(
                        "SELECT id FROM report_source_scopes WHERE site_id=:s"
                        "ite AND (:scope IS NULL OR id=:scope) ORDER BY id LIMIT 2"
                    ),
                    {"site": site_id, "scope": self._report_source_scope_id},
                )
                .scalars()
                .all()
            )
            scope = int(scopes[0]) if len(scopes) == 1 else None
            rows = (
                connection.execute(
                    sa.text("""SELECT d.report_type,d.report_date,d.id AS dataset_id,
                p.version_id,r.publication_revision
                FROM report_dataset_scope_assignments a
                JOIN daily_datasets d ON d.id=a.dataset_id AND d.site_id=a.site_id
                JOIN dataset_publications p ON p.dataset_id=d.id
                JOIN dataset_versions v ON v.id=p.version_id
                    AND v.dataset_id=d.id AND v.status='published'
                JOIN report_publication_revisions r ON r.dataset_id=d.id
                    AND r.site_id=a.site_id
                    AND r.report_source_scope_id=a.report_source_scope_id
                WHERE a.site_id=:site AND a.report_source_scope_id=:scope
                  AND d.report_type IN ('business_report','return_report')
                ORDER BY d.report_type,d.report_date,d.id"""),
                    {"site": site_id, "scope": scope},
                )
                .mappings()
                .all()
                if scope
                else []
            )
            by_date = {(row["report_type"], row["report_date"]): row for row in rows}
            if len(by_date) != len(rows):
                raise StyleAnalyticsError()
            snapshot = snapshot_digest(
                {
                    "principal": principal_binding,
                    "site": site_id,
                    "scope": scope,
                    "readiness": readiness.model_dump(),
                    "publications": [dict(row) for row in rows],
                    "from": from_date,
                    "to": to_date,
                    "page_size": page_size,
                }
            )
            if expected_snapshot is not None and expected_snapshot != snapshot:
                raise AnalysisRevisionConflict()
            total = (to_date - from_date).days + 1
            offset = (page - 1) * page_size
            items = []
            for index in range(offset, min(offset + page_size, total)):
                day = from_date + timedelta(days=index)
                item: dict[str, Any] = {"date": day.isoformat()}
                for kind in ("business_report", "return_report"):
                    row = by_date.get((kind, day))
                    item[kind] = (
                        None
                        if row is None
                        else {
                            "dataset_id": str(row["dataset_id"]),
                            "version_id": str(row["version_id"]),
                            "publication_revision": int(row["publication_revision"]),
                        }
                    )
                items.append(item)
            sources = {}
            for kind in ("business_report", "return_report"):
                dates = sorted(
                    row["report_date"] for row in rows if row["report_type"] == kind
                )
                sources[kind] = {
                    "first_published_date": dates[0].isoformat() if dates else None,
                    "latest_published_date": dates[-1].isoformat() if dates else None,
                    "published_report_count": len(dates),
                    "published_days_in_selection": sum(
                        from_date <= day <= to_date for day in dates
                    ),
                }
            connection.commit()
            return {
                "schema_version": "clsen-sales-availability-v1",
                "site_id": str(site_id),
                "site_code": site_code,
                "report_source_scope_id": str(scope) if scope else None,
                "source_scope_state": "confirmed"
                if scope
                else "missing"
                if not scopes
                else "ambiguous",
                "reporting_timezone": reporting_timezone,
                "queried_at": queried.replace(tzinfo=UTC).isoformat(),
                "readiness": readiness.model_dump(mode="json")
                | {"scope": "site_prerequisites"},
                "source_availability": sources,
                "from_date": from_date.isoformat(),
                "to_date": to_date.isoformat(),
                "snapshot": snapshot,
                "days": items,
                "page": page,
                "page_size": page_size,
                "total_days": total,
                "has_more": offset + page_size < total,
                "next_page": page + 1 if offset + page_size < total else None,
                "supported_cycles": ["week", "month", "quarter", "year"],
                "notes": [
                    "Availability describes published report dates, not a final "
                    "return-event completeness guarantee.",
                    "Numeric reads independently validate the current catalog and "
                    "return-dedup publication set.",
                    "A missing publication is not zero sales or zero returns; "
                    "discovery is not source completeness.",
                ],
            }
        except BaseException:
            connection.rollback()
            raise
        finally:
            connection.close()

    def report(
        self,
        *,
        site_id: int,
        site_code: str,
        reporting_timezone: str,
        query: SalesReportQuery,
        principal_binding: str,
        timings: dict[str, float] | None = None,
    ) -> (
        SalesReportResponse
        | SalesReportSourcesResponse
        | SalesReportCalendarResponse
        | SalesReportQualityResponse
        | SalesReportRankingResponse
    ):
        began = perf_counter()
        connection = self._begin()
        sql_started: list[float] = []
        sql_elapsed = 0.0

        def before_sql(*args: Any) -> None:
            sql_started.append(perf_counter())

        def after_sql(*args: Any) -> None:
            nonlocal sql_elapsed
            sql_elapsed += (perf_counter() - sql_started.pop()) * 1000

        if timings is not None:
            sa.event.listen(connection, "before_cursor_execute", before_sql)
            sa.event.listen(connection, "after_cursor_execute", after_sql)
        try:
            instant = connection.scalar(sa.text("SELECT UTC_TIMESTAMP(6)"))
            today = (
                instant.replace(tzinfo=UTC)
                .astimezone(ZoneInfo(reporting_timezone))
                .date()
            )
            try:
                windows, current_id, baseline_id, trend_ids, alignment = report_windows(
                    query, today
                )
                detail_windows = (
                    breakdown_windows(
                        query, next(w for w in windows if w.period_id == current_id)
                    )
                    if query.view not in {"calendar", "sources"}
                    else []
                )
                breakdown_ids = [w.period_id for w in detail_windows]
                windows = sorted(
                    {w.period_id: w for w in [*detail_windows, *windows]}.values(),
                    key=lambda w: (w.from_date, w.to_date),
                )
            except (ValueError, OverflowError) as error:
                raise ReportRangeError() from error
            start = min(window.from_date for window in windows)
            end = max(window.to_date for window in windows)
            context = self._resolve(
                connection,
                site_id=site_id,
                from_date=start,
                to_date=end,
                catalog_version_id=None,
                fact_basis="current",
                return_basis=query.return_basis,
            )
            review: dict[str, Any] = {
                "state": "not_checked",
                "message": "未启用平台身份核对。",
                "blocked_keys": [],
            }
            if os.getenv("APP_CATALOG_PRODUCTION_SOURCES_ENABLED") == "true":
                from app.catalog.platform_evidence import catalog_platform_review

                review = catalog_platform_review(
                    connection,
                    site_id=site_id,
                    catalog_version_id=context.catalog_version_id,
                    scope_id=context.report_source_scope_id,
                )
                connection.info["platform_conflicts_json"] = json.dumps(
                    review.get("blocked_keys", [])
                )
            parameters = self._parameters(context, start, end) | {
                "style_id": None,
                "selected_sku_id": None,
            }
            refs = PublicationRefs.build(
                mode="current", snapshot_id=None, members=list(context.all_members)
            )
            # Freshness is site/source metadata, independent of the selected
            # business period; old historical selections must not look current.
            latest_sources = dict(
                connection.execute(
                    sa.text("""
                SELECT d.report_type, MAX(d.report_date) AS latest_date
                FROM report_dataset_scope_assignments a
                JOIN daily_datasets d ON d.id=a.dataset_id AND d.site_id=a.site_id
                JOIN dataset_publications p ON p.dataset_id=d.id
                JOIN dataset_versions v ON v.id=p.version_id
                    AND v.dataset_id=d.id AND v.status='published'
                WHERE a.site_id=:site AND a.report_source_scope_id=:scope
                  AND d.report_type IN ('business_report','return_report')
                GROUP BY d.report_type
            """),
                    {"site": site_id, "scope": context.report_source_scope_id},
                )
                .tuples()
                .all()
            )
            canonical = query.model_dump(
                mode="json",
                exclude={
                    "expected_snapshot",
                    "expected_source",
                    "sections",
                    "page",
                    "view",
                    "include_reason_rankings",
                    "quality_filter",
                    "page_size",
                    "ranking_by",
                    "reason_code",
                    "entity_periods",
                    "include_return_sales_ratio",
                },
            )
            if query.cycle != "custom":
                canonical.pop("from_date", None)
                canonical.pop("to_date", None)
            if query.trend_basis == "calendar":
                canonical.pop("trend_basis", None)
            canonical["as_of"] = (query.as_of or today).isoformat()
            for field in ("style_ids", "sku_ids"):
                if canonical[field]:
                    canonical[field] = sorted(canonical[field], key=int)
            source_identity = {
                "site": site_id,
                "scope": context.report_source_scope_id,
                "query": canonical,
                "catalog": context.catalog_version_id,
                "dedup": context.return_dedup_snapshot_id,
                "config": context.site_config_version_id,
                "publications": refs.members_digest,
                "platform_review": review,
                "latest_sources": latest_sources,
            }
            source_reference = snapshot_digest(source_identity)
            snapshot = snapshot_digest(
                source_identity
                | {"principal": principal_binding, "page_size": query.page_size}
                | (
                    {"quality_filter": query.quality_filter or "all", "view": "quality"}
                    if query.view == "quality"
                    else {
                        "view": "ranking",
                        "ranking_by": query.ranking_by,
                        "reason_code": query.reason_code,
                    }
                    if query.view == "ranking"
                    else {}
                )
            )
            if (
                query.expected_source is not None
                and query.expected_source != source_reference
            ):
                raise AnalysisRevisionConflict()
            if (
                query.expected_snapshot is not None
                and query.expected_snapshot != snapshot
            ) or (query.page > 1 and query.expected_snapshot is None):
                raise AnalysisRevisionConflict()
            provenance = ReportProvenance(
                catalog_version_id=str(context.catalog_version_id),
                catalog_version=context.catalog_version,
                return_dedup_snapshot_id=str(context.return_dedup_snapshot_id),
                site_config_version_id=str(context.site_config_version_id),
                publication_members_digest=refs.members_digest,
                publication_member_count=len(refs.members),
                published_member_count=sum(
                    member.report_status == "published" for member in refs.members
                ),
                consistent_as_of=context.consistent_as_of,
                latest_business_report_date=latest_sources.get("business_report"),
                latest_return_report_date=latest_sources.get("return_report"),
            )
            if query.view == "sources":
                offset = (query.page - 1) * query.page_size
                published_members = [
                    member
                    for member in refs.members
                    if member.report_status == "published"
                ]
                more = offset + query.page_size < len(published_members)
                source_result = SalesReportSourcesResponse(
                    site_id=str(site_id),
                    report_source_scope_id=str(context.report_source_scope_id),
                    snapshot=snapshot,
                    source_reference=source_reference,
                    provenance=provenance,
                    items=published_members[offset : offset + query.page_size],
                    page=query.page,
                    page_size=query.page_size,
                    total_items=len(published_members),
                    has_more=more,
                    next_page=query.page + 1 if more else None,
                )
                connection.commit()
                return source_result
            styles = {
                str(row["style_id"]): dict(row)
                for row in _platform_execute(
                    connection, report_sql.STYLE_IDENTITIES_SQL, parameters
                ).mappings()
            }
            all_skus = [
                dict(row)
                for row in _platform_execute(
                    connection, report_sql.SKU_IDENTITIES_SQL, parameters
                ).mappings()
            ]
            if query.style_ids and set(query.style_ids) - styles.keys():
                raise CatalogStyleNotFound()
            permitted = [
                row
                for row in all_skus
                if not query.style_ids or str(row["style_id"]) in query.style_ids
            ]
            if query.sku_ids and set(query.sku_ids) - {
                str(row["sku_id"]) for row in permitted
            }:
                raise AnalysisSkuNotFound()
            skus = [
                row
                for row in permitted
                if not query.sku_ids or str(row["sku_id"]) in query.sku_ids
            ]
            if query.style_ids or query.sku_ids:
                selected_styles = {str(row["style_id"]) for row in skus} | set(
                    query.style_ids or []
                )
                styles = {
                    key: row for key, row in styles.items() if key in selected_styles
                }
            if query.view == "calendar":
                window = next(w for w in windows if w.period_id == current_id)
                day_parameters = self._parameters(
                    context, window.from_date, window.to_date
                ) | {"style_id": None, "selected_sku_id": None}
                day_rows: list[dict[date, list[Any]]] = []
                for is_returns, unresolved in (
                    (False, False),
                    (True, False),
                    (True, True),
                ):
                    statement, bindings = report_sql.window_facts_sql(
                        query,
                        [window],
                        returns=is_returns,
                        unresolved=unresolved,
                        daily=True,
                    )
                    buckets: dict[date, list[Any]] = defaultdict(list)
                    for row in _platform_execute(
                        connection, statement, day_parameters | bindings
                    ).mappings():
                        buckets[row["metric_date"]].append(row)
                    day_rows.append(buckets)
                published = {
                    (m.report_type, m.report_date)
                    for m in context.all_members
                    if m.report_status == "published"
                }
                days = []
                mapped_count = sum(bool(row["has_mapping"]) for row in skus)
                for offset in range((window.to_date - window.from_date).days + 1):
                    day = window.from_date + timedelta(days=offset)
                    facts = report_facts(
                        aggregate_totals(
                            day,
                            day,
                            day_rows[0][day],
                            day_rows[1][day],
                            context.all_members,
                            query.return_basis,
                            sum(
                                int(row["unresolved_rows"]) for row in day_rows[2][day]
                            ),
                        )
                    )
                    if mapped_count < len(skus) or not skus:
                        for metric in ("units", "returns"):
                            metric_quality = getattr(facts.quality, metric)
                            metric_quality.is_partial = True
                            if not mapped_count:
                                setattr(facts.values, metric, None)
                                metric_quality.value_state = "identity_unmapped"
                                metric_quality.null_reason = "identity_unmapped"
                    days.append(
                        ReportCalendarDay(
                            date=day,
                            values=facts.values,
                            quality=facts.quality,
                            business_published=("business_report", day) in published,
                            return_published=("return_report", day) in published,
                        )
                    )
                result_calendar = SalesReportCalendarResponse(
                    site_id=str(site_id),
                    report_source_scope_id=str(context.report_source_scope_id),
                    reporting_timezone=reporting_timezone,
                    as_of=query.as_of or today,
                    snapshot=snapshot,
                    source_reference=source_reference,
                    window=window,
                    provenance=provenance,
                    days=days,
                )
                connection.commit()
                return result_calendar
            fact_windows = (
                [next(w for w in windows if w.period_id == current_id)]
                if query.view == "quality"
                else windows
            )
            brief_sections = set(query.sections) if query.view == "brief" else None
            comparison_ids = {
                w.period_id
                for w in comparison_windows(
                    query, next(w for w in windows if w.period_id == current_id)
                )
            }
            need_entities = brief_sections is None or bool(
                brief_sections & {"entities", "rankings"}
            )
            if brief_sections is not None:
                needed = {current_id}
                if "comparisons" in brief_sections:
                    needed.update(
                        w.period_id
                        for w in comparison_windows(
                            query, next(w for w in windows if w.period_id == current_id)
                        )
                    )
                if "trend" in brief_sections:
                    needed.update(trend_ids)
                    needed.update(breakdown_ids)
                else:
                    trend_ids, breakdown_ids = [], []
                fact_windows = [w for w in fact_windows if w.period_id in needed]
            rows_by_period: dict[bool, dict[str, list[Any]]] = {
                False: defaultdict(list),
                True: defaultdict(list),
            }
            for is_returns in (False, True):
                statement, bindings = report_sql.window_facts_sql(
                    query, fact_windows, returns=is_returns
                )
                for row in _platform_execute(
                    connection, statement, parameters | bindings
                ).mappings():
                    rows_by_period[is_returns][row["period_id"]].append(row)
            unresolved_by_period: dict[str, list[Any]] = defaultdict(list)
            unresolved_sql, unresolved_bindings = report_sql.window_facts_sql(
                query, fact_windows, returns=True, unresolved=True
            )
            for row in _platform_execute(
                connection, unresolved_sql, parameters | unresolved_bindings
            ).mappings():
                unresolved_by_period[row["period_id"]].append(row)
            current_window = next(
                window for window in windows if window.period_id == current_id
            )
            quality = self._coverage_and_buckets(
                connection,
                context=context,
                from_date=current_window.from_date,
                to_date=current_window.to_date,
                return_basis=query.return_basis,
            )
            bc, rc = quality.coverage.business, quality.coverage.returns
            site_quality: dict[str, int | str] = {
                "scope": "site",
                "unmatched_business_rows": bc.unmatched_rows,
                "unmatched_return_rows": rc.unmatched_rows,
                "excluded_business_rows": bc.excluded_rows,
                "excluded_return_rows": rc.excluded_rows,
                "unresolved_return_rows": int(rc.unresolved_rows or 0),
            }
            by_entity: dict[str, list[dict[str, Any]]] = defaultdict(list)
            aggregate_started = perf_counter()
            for sku_member in skus:
                key = (
                    f"sku:{sku_member['sku_id']}"
                    if query.dimension == "sku"
                    else f"style:{sku_member['style_id']}"
                )
                by_entity[key].append(sku_member)
            if query.dimension == "style":
                for key in styles:
                    by_entity.setdefault(f"style:{key}", [])
            periods = []
            root_values = {}
            entity_values: dict[str, dict[str, Any]] = {key: {} for key in by_entity}
            by_window = {window.period_id: window for window in windows}
            for window in fact_windows:
                period_entities = need_entities and (
                    query.entity_periods == "all"
                    or window.period_id in {current_id, *comparison_ids}
                )
                business = rows_by_period[False][window.period_id]
                returns = rows_by_period[True][window.period_id]
                unresolved_rows = unresolved_by_period[window.period_id]
                pending = sum(int(row["unresolved_rows"]) for row in unresolved_rows)
                period = aggregate_totals(
                    window.from_date,
                    window.to_date,
                    business,
                    returns,
                    context.all_members,
                    query.return_basis,
                    pending,
                )
                facts = report_facts(period)
                root_mapped_count = sum(bool(member["has_mapping"]) for member in skus)
                if root_mapped_count < len(skus) or not skus:
                    for metric in ("units", "returns"):
                        metric_quality = getattr(facts.quality, metric)
                        metric_quality.is_partial = True
                        if not root_mapped_count:
                            setattr(facts.values, metric, None)
                            metric_quality.value_state = "identity_unmapped"
                            metric_quality.null_reason = "identity_unmapped"
                root_values[window.period_id] = facts
                coverage: dict[ReportType, PeriodCoverage] = {}
                for kind in ("business_report", "return_report"):
                    publication_members = [
                        m
                        for m in context.all_members
                        if m.report_type == kind
                        and window.from_date <= m.report_date <= window.to_date
                    ]
                    coverage[kind] = PeriodCoverage(
                        published_days=sum(
                            m.report_status == "published" for m in publication_members
                        ),
                        expected_days=(window.to_date - window.from_date).days + 1,
                        missing_dates=[
                            m.report_date
                            for m in publication_members
                            if m.report_status == "missing"
                        ],
                    )
                periods.append(
                    ReportPeriod(window=window, facts=facts, coverage=coverage)
                )
                # Index once per period, rather than rescan all facts per entity.
                entity_for_sku = (
                    {
                        int(member["sku_id"]): key
                        for key, members in by_entity.items()
                        for member in members
                    }
                    if period_entities
                    else {}
                )
                own_business_rows: dict[str, list[Any]] = defaultdict(list)
                own_return_rows: dict[str, list[Any]] = defaultdict(list)
                own_pending_rows: dict[str, int] = defaultdict(int)
                for row in business if period_entities else []:
                    if (entity := entity_for_sku.get(int(row["sku_id"]))) is not None:
                        own_business_rows[entity].append(row)
                for row in returns if period_entities else []:
                    if (entity := entity_for_sku.get(int(row["sku_id"]))) is not None:
                        own_return_rows[entity].append(row)
                for row in unresolved_rows if period_entities else []:
                    if (entity := entity_for_sku.get(int(row["sku_id"]))) is not None:
                        own_pending_rows[entity] += int(row["unresolved_rows"])
                for key, members in by_entity.items() if period_entities else []:
                    own = aggregate_totals(
                        window.from_date,
                        window.to_date,
                        own_business_rows[key],
                        own_return_rows[key],
                        context.all_members,
                        query.return_basis,
                        own_pending_rows[key],
                    )
                    own_facts = report_facts(own)
                    mapped_count = sum(bool(m["has_mapping"]) for m in members)
                    if mapped_count < len(members) or not members:
                        for metric in ("units", "returns"):
                            metric_quality = getattr(own_facts.quality, metric)
                            metric_quality.is_partial = True
                            if not mapped_count:
                                setattr(own_facts.values, metric, None)
                                metric_quality.value_state = "identity_unmapped"
                                metric_quality.null_reason = "identity_unmapped"
                    entity_values[key][window.period_id] = own_facts
            if timings is not None:
                timings["aggregate"] = (perf_counter() - aggregate_started) * 1000
            if query.view == "quality":
                from app.analytics.report_quality import quality_report

                result_quality = quality_report(
                    query=query,
                    window=current_window,
                    site_id=str(site_id),
                    scope_id=str(context.report_source_scope_id),
                    source_reference=source_reference,
                    snapshot=snapshot,
                    provenance=provenance,
                    styles=styles,
                    skus=skus,
                    by_entity=by_entity,
                    facts=entity_values,
                    current_id=current_id,
                    current=root_values[current_id],
                    members=context.all_members,
                    site_quality=site_quality,
                    selected_unresolved_rows=sum(
                        int(row["unresolved_rows"])
                        for row in unresolved_by_period[current_id]
                    ),
                )
                connection.commit()
                return result_quality
            mapped = {
                key: sum(bool(member["has_mapping"]) for member in members)
                for key, members in by_entity.items()
            }
            identity_partial = any(
                mapped[key] < len(members) or not members
                for key, members in by_entity.items()
            )
            baseline_ids = [
                item.period_id
                for item in comparison_windows(query, by_window[current_id])
            ]
            if brief_sections is not None and "comparisons" not in brief_sections:
                baseline_ids = []
                baseline_id = None
            comparisons = [
                compare_periods(
                    by_window[current_id],
                    by_window[period_id],
                    root_values,
                    alignment,
                    identity_partial=identity_partial,
                )
                for period_id in baseline_ids
            ]
            comparison = comparisons[0] if comparisons else None
            candidates = []
            for key, members in by_entity.items() if need_entities else []:
                style = (
                    styles[str(members[0]["style_id"])]
                    if members
                    else styles[key.split(":")[1]]
                )
                status = (
                    members[0]["status"]
                    if query.dimension == "sku"
                    else style["status"]
                )
                figures = entity_values[key][current_id].values
                candidates.append(
                    {
                        "entity_id": key,
                        "units": figures.units,
                        "returns": figures.returns,
                        "mapped_sku_count": mapped[key],
                        "status": status,
                    }
                )
            if query.view == "ranking":
                ranking_metric: Literal["units", "returns"] = (
                    "units" if query.ranking_by == "units" else "returns"
                )
                ranking_candidates = []
                for candidate in candidates:
                    facts = entity_values[candidate["entity_id"]][current_id]
                    amount = getattr(facts.values, ranking_metric)
                    if query.ranking_by == "reason" and amount is not None:
                        amount = next(
                            (
                                item.quantity
                                for item in facts.return_reasons
                                if item.code == query.reason_code
                            ),
                            0,
                        )
                    ranking_candidates.append(candidate | {ranking_metric: amount})
                complete = quantity_ranking(
                    ranking_candidates,
                    metric=ranking_metric,
                    descending=True,
                    limit=len(candidates),
                    include_inactive=query.include_inactive,
                )
                ranking_offset = (query.page - 1) * query.page_size
                items = []
                quantities = {
                    candidate["entity_id"]: candidate[ranking_metric]
                    for candidate in ranking_candidates
                }
                for entry in complete.entries[
                    ranking_offset : ranking_offset + query.page_size
                ]:
                    members = by_entity[entry.entity_id]
                    sku = members[0] if query.dimension == "sku" else None
                    style = (
                        styles[str(members[0]["style_id"])]
                        if members
                        else styles[entry.entity_id.split(":")[1]]
                    )
                    facts = entity_values[entry.entity_id][current_id]
                    assert quantities[entry.entity_id] is not None
                    items.append(
                        ReportRankingItem(
                            entity_id=entry.entity_id,
                            style_id=str(style["style_id"]),
                            style_code=style["style_code"],
                            sku_id=str(sku["sku_id"]) if sku else None,
                            standard_color=sku["standard_color"] if sku else None,
                            standard_size=sku["standard_size"] if sku else None,
                            quantity=quantities[entry.entity_id],
                            total_returns=facts.values.returns,
                            is_partial=getattr(
                                facts.quality, ranking_metric
                            ).is_partial,
                            return_reasons=facts.return_reasons,
                            return_sales_ratio=return_sales_ratio(facts)
                            if query.include_return_sales_ratio
                            else None,
                        )
                    )
                has_more = ranking_offset + len(items) < complete.total_eligible
                return SalesReportRankingResponse(
                    site_id=str(site_id),
                    report_source_scope_id=str(context.report_source_scope_id),
                    source_reference=source_reference,
                    snapshot=snapshot,
                    window=by_window[current_id],
                    ranking_by=query.ranking_by,
                    reason_code=query.reason_code,
                    items=items,
                    page=query.page,
                    page_size=query.page_size,
                    total_items=complete.total_eligible,
                    excluded_count=complete.excluded_count,
                    has_more=has_more,
                    next_page=query.page + 1 if has_more else None,
                )
            rankings: dict[
                Literal["highest_units", "lowest_units", "highest_returns"],
                QuantityRanking,
            ] = {
                cast(
                    Literal["highest_units", "lowest_units", "highest_returns"], name
                ): quantity_ranking(
                    candidates,
                    metric=cast(Literal["units", "returns"], metric),
                    descending=descending,
                    limit=query.ranking_limit,
                    include_inactive=query.include_inactive,
                )
                for name, metric, descending in (
                    ("highest_units", "units", True),
                    ("lowest_units", "units", False),
                    ("highest_returns", "returns", True),
                )
            }
            reason_rankings = None
            if query.include_reason_rankings and (
                brief_sections is None
                or ("reasons" in brief_sections and need_entities)
            ):
                from app.analytics.report_models import ReportReasonRanking

                reason_rankings = []
                for reason in root_values[current_id].return_reasons:
                    reason_candidates = []
                    for candidate in candidates:
                        facts = entity_values[candidate["entity_id"]][current_id]
                        quantity = (
                            next(
                                (
                                    item.quantity
                                    for item in facts.return_reasons
                                    if item.code == reason.code
                                ),
                                0,
                            )
                            if facts.values.returns is not None
                            else None
                        )
                        reason_candidates.append(candidate | {"returns": quantity})
                    reason_rankings.append(
                        ReportReasonRanking(
                            code=reason.code,
                            label=reason.label,
                            ranking=quantity_ranking(
                                reason_candidates,
                                metric="returns",
                                descending=True,
                                limit=query.ranking_limit,
                                include_inactive=query.include_inactive,
                            ),
                        )
                    )
            displayed = (
                set(by_entity)
                if query.view == "entities"
                else {
                    item.entity_id
                    for rank in rankings.values()
                    for item in rank.entries
                }
            )
            if reason_rankings:
                displayed.update(
                    entry.entity_id
                    for item in reason_rankings
                    for entry in item.ranking.entries
                )
            # Keep explicitly selected unmapped identities visible.
            if need_entities and (query.style_ids or query.sku_ids):
                displayed = set(by_entity)
            entities = []
            for key in sorted(displayed):
                members = by_entity[key]
                sku = members[0] if query.dimension == "sku" else None
                style = (
                    styles[str(members[0]["style_id"])]
                    if members
                    else styles[key.split(":")[1]]
                )
                included_periods = {current_id, *baseline_ids}
                if query.entity_trend and query.entity_periods == "all":
                    included_periods.update(trend_ids)
                if query.entity_periods == "all":
                    included_periods.update(breakdown_ids)
                own_comparisons = [
                    compare_periods(
                        by_window[current_id],
                        by_window[period_id],
                        entity_values[key],
                        alignment,
                        identity_partial=mapped[key] < len(members) or not members,
                    )
                    for period_id in baseline_ids
                ]
                own_comparison = own_comparisons[0] if own_comparisons else None
                entities.append(
                    ReportEntity(
                        entity_id=key,
                        style_id=str(style["style_id"]),
                        sku_id=str(sku["sku_id"]) if sku else None,
                        style_code=style["style_code"],
                        label=f"{sku['standard_color']} · {sku['standard_size']}"
                        if sku
                        else style["standard_name"],
                        standard_color=sku["standard_color"] if sku else None,
                        standard_size=sku["standard_size"] if sku else None,
                        status=sku["status"] if sku else style["status"],
                        selected_sku_count=len(members),
                        mapped_sku_count=mapped[key],
                        periods={
                            period: entity_values[key][period]
                            for period in sorted(included_periods)
                        },
                        comparison=own_comparison,
                        comparisons=own_comparisons,
                        return_sales_ratio=return_sales_ratio(
                            entity_values[key][current_id]
                        )
                        if query.include_return_sales_ratio
                        else None,
                    )
                )
            platform = _platform_result(
                self,
                connection,
                context,
                review,
                by_window[current_id].from_date,
                by_window[current_id].to_date,
                query.return_basis,
            ) | {"metric_scope": "site"}
            if isinstance(platform.get("pending_metrics"), dict):
                platform["pending_metrics"] = {
                    key: value
                    for key, value in platform["pending_metrics"].items()
                    if key != "sales"
                }
            result = SalesReportResponse(
                source_reference=source_reference,
                return_sales_ratio=return_sales_ratio(root_values[current_id])
                if query.include_return_sales_ratio
                else None,
                site_id=str(site_id),
                site_code=site_code,
                report_source_scope_id=str(context.report_source_scope_id),
                reporting_timezone=reporting_timezone,
                as_of=query.as_of or today,
                snapshot=snapshot,
                query=query.model_copy(
                    update={
                        "expected_snapshot": None,
                        "expected_source": None,
                        "as_of": query.as_of or today,
                    }
                ),
                current_period_id=current_id,
                baseline_period_id=baseline_id,
                trend_period_ids=trend_ids,
                breakdown_period_ids=breakdown_ids,
                periods=periods,
                comparison=comparison,
                comparisons=comparisons,
                entities=entities,
                rankings=rankings,
                reason_rankings=reason_rankings,
                selected_entity_count=len(by_entity),
                site_quality=site_quality,
                platform_identity_review=platform,
                provenance=provenance,
                warnings=[
                    "汇总/趋势/排行属于同一已归属事实的不同视角，不互相相加；period_id引用唯一期间。",
                    "主数量仅含本次选择中已归属目录的事实；站点未匹配/排除/待核行数另列，不猜归某款。",
                    "排行基于已观察件数，零值包括在内；无已批准映射或无可观察数量的对象不参评；默认不排名停用商品。",
                    "未结束期间只统计至as_of；缺报不补零、不外推；查询时间与最新报表日期分别解释。",
                    "退货事件完整性可能未确定；退货数量及原因不等于同期销售订单批次最终退货率，也不等于实物回库。",
                    "站点待核行数与目标数量分开；不重复累计多个视角；比较不完整时仅给已观察差值。",
                    "来源版本可按sources视图分页核对；知识库版本独立，不承诺跨服务原子快照。",
                ],
            )
            connection.commit()
            return result
        except BaseException:
            connection.rollback()
            raise
        finally:
            if timings is not None:
                timings["sql_execute"] = sql_elapsed
                timings["build"] = (perf_counter() - began) * 1000
                sa.event.remove(connection, "before_cursor_execute", before_sql)
                sa.event.remove(connection, "after_cursor_execute", after_sql)
            connection.info.pop("platform_conflicts_json", None)
            connection.close()
