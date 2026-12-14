"""Typed, quantity-only sections of the existing authoritative report."""

from app.analytics.report_models import (
    BriefPeriod,
    SalesReportBriefResponse,
    SalesReportResponse,
)


def brief_report(report: SalesReportResponse) -> SalesReportBriefResponse:
    sections = set(report.query.sections)
    ids = {report.current_period_id}
    comparisons = report.comparisons if "comparisons" in sections else []
    ids.update(item.baseline_period_id for item in comparisons)
    trend = report.trend_period_ids if "trend" in sections else []
    ids.update(trend)
    breakdown = report.breakdown_period_ids if "trend" in sections else []
    ids.update(breakdown)
    entities = []
    if sections & {"entities", "rankings"}:
        for entity in report.entities:
            entities.append(
                entity.model_copy(
                    update={
                        "periods": {
                            key: value
                            for key, value in entity.periods.items()
                            if key
                            in (
                                ids
                                if "entities" in sections
                                else {report.current_period_id}
                            )
                        },
                        "comparison": None,
                        "comparisons": [
                            item
                            for item in entity.comparisons
                            if item.baseline_period_id in ids
                        ]
                        if "entities" in sections
                        else [],
                    }
                )
            )
    assert report.source_reference is not None
    return SalesReportBriefResponse(
        return_sales_ratio=report.return_sales_ratio,
        site_id=report.site_id,
        site_code=report.site_code,
        report_source_scope_id=report.report_source_scope_id,
        reporting_timezone=report.reporting_timezone,
        as_of=report.as_of,
        snapshot=report.snapshot,
        source_reference=report.source_reference,
        query=report.query,
        current_period_id=report.current_period_id,
        periods=[
            BriefPeriod(
                window=p.window,
                values=p.facts.values,
                quality=p.facts.quality,
                coverage=p.coverage,
            )
            for p in report.periods
            if p.window.period_id in ids
        ],
        comparisons=comparisons,
        trend_period_ids=trend,
        breakdown_period_ids=breakdown,
        rankings=report.rankings if "rankings" in sections else {},
        reason_rankings=report.reason_rankings
        if "reasons" in sections and sections & {"entities", "rankings"}
        else None,
        entities=entities,
        selected_entity_count=report.selected_entity_count,
        returned_entity_count=len(entities),
        entity_scope=(
            "selection"
            if report.query.style_ids or report.query.sku_ids
            else "ranking_members"
        )
        if sections & {"entities", "rankings"}
        else "none",
        reasons={
            p.window.period_id: p.facts.return_reasons
            for p in report.periods
            if p.window.period_id in ids
        }
        if "reasons" in sections
        else {},
        site_quality=report.site_quality,
        provenance=report.provenance,
        warnings=report.warnings,
    )
