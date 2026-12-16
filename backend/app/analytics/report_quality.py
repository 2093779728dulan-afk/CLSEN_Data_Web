"""Read-only quality projection over the full permitted selection."""

from typing import Any

from app.analytics.report_models import (
    ReportFacts,
    ReportProvenance,
    ReportQualityItem,
    ReportWindow,
    SalesReportQualityResponse,
    SalesReportQuery,
)


def quality_report(
    *,
    query: SalesReportQuery,
    window: ReportWindow,
    site_id: str,
    scope_id: str,
    source_reference: str,
    snapshot: str,
    provenance: ReportProvenance,
    styles: dict[str, Any],
    skus: list[Any],
    by_entity: dict[str, list[Any]],
    facts: dict[str, dict[str, ReportFacts]],
    current_id: str,
    current: ReportFacts,
    members: Any,
    site_quality: dict[str, int | str],
    selected_unresolved_rows: int = 0,
) -> SalesReportQualityResponse:
    items: list[ReportQualityItem] = []
    counts: dict[str, int] = {
        "selected_unresolved_return_rows": selected_unresolved_rows,
        "unmapped_skus": 0,
        "excluded_entities": 0,
        "excluded_units": 0,
        "excluded_returns": 0,
        "inactive_entities": 0,
        "unknown_units": 0,
        "unknown_returns": 0,
        "missing_business_days": 0,
        "missing_return_days": 0,
    }
    for member in members:
        if (
            member.report_status == "missing"
            and window.from_date <= member.report_date <= window.to_date
        ):
            counts[
                "missing_business_days"
                if member.report_type == "business_report"
                else "missing_return_days"
            ] += 1
            items.append(
                ReportQualityItem(
                    kind="missing",
                    key=f"missing:{member.report_type}:{member.report_date}",
                    label=member.report_date.isoformat(),
                    reasons=["publication_missing"],
                    report_type=member.report_type,
                    report_date=member.report_date,
                )
            )
    for sku in sorted(skus, key=lambda row: int(row["sku_id"])):
        if not sku["has_mapping"]:
            counts["unmapped_skus"] += 1
            style = styles[str(sku["style_id"])]
            items.append(
                ReportQualityItem(
                    kind="unmapped",
                    key=f"unmapped:{sku['sku_id']}",
                    label=str(style["style_code"]),
                    reasons=["identity_unmapped"],
                    style_id=str(sku["style_id"]),
                    sku_id=str(sku["sku_id"]),
                    standard_color=sku["standard_color"],
                    standard_size=sku["standard_size"],
                )
            )
    for key, group in sorted(by_entity.items()):
        style_id = str(group[0]["style_id"]) if group else key.split(":")[1]
        style = styles[style_id]
        status = group[0]["status"] if query.dimension == "sku" else style["status"]
        reasons = []
        inactive = status != "enabled" and not query.include_inactive
        if inactive:
            reasons.append("inactive_excluded")
            counts["inactive_entities"] += 1
        unmapped = not any(row["has_mapping"] for row in group)
        if unmapped:
            reasons.append("identity_unmapped")
        for metric in ("units", "returns"):
            unknown = getattr(facts[key][current_id].values, metric) is None
            if unknown:
                reasons.append(f"{metric}_unknown")
                counts[f"unknown_{metric}"] += 1
            if inactive or unmapped or unknown:
                counts[f"excluded_{metric}"] += 1
        if reasons:
            counts["excluded_entities"] += 1
            sku = group[0] if query.dimension == "sku" else None
            items.append(
                ReportQualityItem(
                    kind="excluded",
                    key=f"excluded:{key}",
                    label=str(style["style_code"]),
                    reasons=reasons,
                    entity_id=key,
                    style_id=style_id,
                    sku_id=str(sku["sku_id"]) if sku else None,
                    standard_color=sku["standard_color"] if sku else None,
                    standard_size=sku["standard_size"] if sku else None,
                )
            )
    selected = [
        item for item in items if query.quality_filter in (None, "all", item.kind)
    ]
    offset = (query.page - 1) * query.page_size
    more = offset + query.page_size < len(selected)
    return SalesReportQualityResponse(
        site_id=site_id,
        report_source_scope_id=scope_id,
        source_reference=source_reference,
        snapshot=snapshot,
        query=query,
        window=window,
        provenance=provenance,
        selected_entity_count=len(by_entity),
        counts=counts,
        site_quality=site_quality,
        return_event_completeness=current.quality.returns.source_completeness,
        items=selected[offset : offset + query.page_size],
        page=query.page,
        page_size=query.page_size,
        total_items=len(selected),
        has_more=more,
        next_page=query.page + 1 if more else None,
        notes=[
            "Counts cover the entire permitted selection, not the displayed ranking.",
            "Exclusion reasons can overlap; excluded_entities counts "
            "stable identities once.",
            "Missing publication is unknown, not zero. Unmapped catalog SKUs "
            "do not prove missing source sales.",
            "site_quality describes site source rows; it must not be "
            "attributed to selected styles.",
            "Event-date returns are not final cohort return rates. "
            "This projection does not confirm mappings.",
        ],
    )
