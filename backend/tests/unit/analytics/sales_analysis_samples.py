"""Synthetic product and report facts; no business API or database access."""

from datetime import UTC, date, datetime
from decimal import Decimal

from app.analytics.analysis_models import AnalysisVariant, SalesAnalysisResponse
from app.analytics.analysis_service import aggregate_period, group_reasons
from app.analytics.analysis_sql import ADDITIVE_FIELDS
from app.analytics.style_models import (
    AnalyticsProvenance,
    CoverageBlock,
    MetricTotals,
    MetricValues,
    PublicationDay,
    PublicationRefs,
    SafeSourceRef,
    SiteCoverage,
    SourceReportCoverage,
    StyleIdentity,
    StyleLedgerResponse,
    StyleLedgerRow,
)
from app.analytics.style_repository import _default_permissions
from app.analytics.style_service import build_site_reconciliation
from app.imports.types import ReportType

DAY = date(2026, 11, 23)


def synthetic_analysis() -> SalesAnalysisResponse:
    kinds: tuple[ReportType, ...] = ("business_report", "return_report")
    members = [
        PublicationDay(
            report_type=kind,
            report_date=DAY,
            report_status="published",
            dataset_id=str(index),
            published_version_id=str(index),
            snapshot_member_id=None,
            pointer_revision=1,
        )
        for index, kind in enumerate(kinds, 1)
    ]
    business = [
        dict.fromkeys(ADDITIVE_FIELDS, 0)
        | {
            "metric_date": DAY,
            "units": 20,
            "sales": Decimal("400.00"),
            "sessions": 100,
            "business_fact_rows": 1,
        }
    ]
    returns = [
        {"metric_date": DAY, "reason": code, "returns": quantity, "return_fact_rows": 1}
        for code, quantity in (
            ("APPAREL_TOO_SMALL", 5),
            ("APPAREL_COLOR", 7),
            (None, 2),
        )
    ]
    period = aggregate_period(DAY, DAY, business, returns, members, "event_date", 0)
    now = datetime(2026, 12, 2, tzinfo=UTC)
    return SalesAnalysisResponse(
        site_id="1",
        site_code="synthetic-us",
        report_source_scope_id="1",
        style=StyleIdentity(
            style_id="1",
            style_code="DEMO-001",
            standard_name="Synthetic shirt",
            status="enabled",
            sku_count=1,
            color_count=1,
            size_count=1,
        ),
        variants=[
            AnalysisVariant(
                sku_id="11",
                standard_color="Navy",
                standard_size="M",
                internal_display_sku="DEMO-001-N-M",
                status="enabled",
                seller_sku_aliases=[
                    SafeSourceRef(
                        source_ref_id="synthetic-alias-1",
                        preview="DEMO-001-N-M",
                        sha256="sha256:" + "a" * 64,
                        is_unsafe=False,
                        is_truncated=False,
                    )
                ],
                metrics=period.metrics,
            )
        ],
        selected_sku_id=None,
        grain="day",
        snapshot="1" * 64,
        summary=period,
        periods=[period],
        return_reasons=group_reasons(returns),
        reason_quantity_total=14,
        unresolved_return_rows=0,
        source_report_coverage=SourceReportCoverage(
            coverage_from=DAY,
            coverage_to=DAY,
            days=members,
            contributing_report_date_from=DAY,
            contributing_report_date_to=DAY,
        ),
        provenance=AnalyticsProvenance(
            catalog_version_id="1",
            catalog_version=1,
            fact_basis="current",
            identity_version_id="1",
            publication_refs=PublicationRefs.build(
                mode="current", snapshot_id=None, members=members
            ),
            return_dedup_snapshot_id="1",
            site_config_version_id="1",
            reporting_timezone="UTC",
            consistent_as_of=now,
            fact_cutoff_at=now,
            from_date=DAY,
            to_date=DAY,
            return_basis="event_date",
            effective_return_basis="event_date",
            trend_effective_return_basis=None,
        ),
        permissions=_default_permissions(),
        platform_identity_review=None,
        observations=[],
        page=1,
        page_size=30,
        has_more=False,
        next_page=None,
        warnings=["Synthetic facts only; cross-system mapping not confirmed."],
    )


def synthetic_ledger() -> StyleLedgerResponse:
    analysis = synthetic_analysis()

    def coverage(kind: ReportType) -> CoverageBlock:
        business = kind == "business_report"
        count = 1 if business else 3
        return CoverageBlock(
            report_type=kind,
            coverage_from=DAY,
            coverage_to=DAY,
            expected_days=1,
            published_days=1,
            missing_days=0,
            eligible_rows=count,
            mapped_rows=count,
            unmatched_rows=0,
            excluded_rows=0,
            unique_rows=None if business else count,
            confirmed_distinct_rows=None if business else 0,
            duplicate_of_rows=None if business else 0,
            unresolved_rows=None if business else 0,
            report_coverage_rate="1.000000",
            identity_decision_rate="1.000000",
            mapping_rate="1.000000",
            dedup_decision_rate=None if business else "1.000000",
            identity_status="complete",
            dedup_status="not_applicable" if business else "complete",
        )

    totals = MetricTotals(
        units=20,
        sales="400.00",
        returns=14,
        sessions=100,
        conversion_numerator=20,
        conversion_denominator=100,
    )
    zero = MetricTotals(
        units=0,
        sales="0.00",
        returns=0,
        sessions=0,
        conversion_numerator=0,
        conversion_denominator=0,
    )
    return_only = MetricTotals(
        units=None,
        sales=None,
        returns=0,
        sessions=None,
        conversion_numerator=None,
        conversion_denominator=None,
    )
    return StyleLedgerResponse(
        rows=[
            StyleLedgerRow(
                **analysis.style.model_dump(),
                source_title_count=1,
                latest_report_date=DAY,
                metrics=MetricValues(
                    **analysis.summary.metrics.model_dump(),
                    sales=analysis.summary.metrics.units.model_copy(
                        update={"value": "400.00"}
                    ),
                ),
            )
        ],
        total_rows=1,
        page=1,
        page_size=30,
        sort="style_code",
        direction="asc",
        coverage=SiteCoverage(
            business=coverage("business_report"), returns=coverage("return_report")
        ),
        reconciliation=build_site_reconciliation(
            source=totals,
            mapped=totals,
            unmatched=zero,
            excluded=zero,
            duplicate=return_only,
            unresolved=return_only,
        ),
        provenance=analysis.provenance,
        permissions=_default_permissions(),
    )
