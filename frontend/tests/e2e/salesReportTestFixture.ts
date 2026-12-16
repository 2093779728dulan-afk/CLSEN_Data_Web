export function reportFixture(cycle = "week") {
  const id = "2026-11-23:2026-11-28";
  const quality = { value_state: "observed", null_reason: null, is_partial: true, observed_days: 6, expected_days: 6, source_completeness: "partial" };
  const facts = { values: { units: 130, returns: 12 }, quality: { units: quality, returns: quality }, return_reasons: [{ code: "APPAREL_TOO_SMALL", label: "尺码偏小", label_status: "mapped", quantity: 12, share_of_observed_returns: "1.000000" }] };
  const rank = { metric: "units", direction: "desc", entries: [{ entity_id: "style:1", rank: 1 }], total_eligible: 1, excluded_count: 1, has_more: false, cutoff_tie_count: 0, includes_zero: true, population: "catalog_members_with_approved_mapping" };
  return { schema_version: "clsen-sales-report-v1", site_id: "1", site_code: "US", report_source_scope_id: "1", reporting_timezone: "UTC", as_of: "2026-11-28", snapshot: "a".repeat(64), source_reference: "d".repeat(64),
    query: { cycle, return_basis: "report_date", dimension: "style" }, current_period_id: id, baseline_period_id: null, trend_period_ids: [id], periods: [{ window: { period_id: id, label: cycle === "year" ? "2026" : cycle === "month" ? "2026-11" : cycle === "quarter" ? "2026-Q4" : "2026-W48", from_date: "2026-11-23", to_date: "2026-11-28", calendar_to_date: "2026-11-29", is_open: true, is_full_calendar_period: false }, facts, coverage: { business_report: { published_days: 6, expected_days: 6, missing_dates: [] }, return_report: { published_days: 6, expected_days: 6, missing_dates: [] } } }], comparison: null,
    entities: [{ entity_id: "style:1", style_id: "1", sku_id: null, style_code: "DEMO-001", label: "合成外套", standard_color: null, standard_size: null, status: "enabled", selected_sku_count: 1, mapped_sku_count: 1, periods: { [id]: facts }, comparison: null }],
    rankings: { highest_units: rank, lowest_units: { ...rank, direction: "asc" }, highest_returns: { ...rank, metric: "returns" } }, selected_entity_count: 2, site_quality: { scope: "site", unmatched_business_rows: 1, unmatched_return_rows: 0, unresolved_return_rows: 0 }, platform_identity_review: null,
    provenance: { catalog_version_id: "1", catalog_version: 1, return_dedup_snapshot_id: "1", site_config_version_id: "1", publication_members_digest: "a".repeat(64), publication_member_count: 12, published_member_count: 12, consistent_as_of: "2026-12-03T01:00:00Z", latest_business_report_date: "2026-11-28", latest_return_report_date: "2026-11-28", fact_basis: "current" }, warnings: [] };
}

export function briefFixture(cycle = "week") {
  const value = reportFixture(cycle);
  return { ...value, comparisons: [], periods: value.periods.map(period => ({ window: period.window, coverage: period.coverage, values: period.facts.values, quality: period.facts.quality })) };
}

export function calendarFixture() {
  return { schema_version: "clsen-sales-calendar-v1", site_id: "1", site_code: "US", report_source_scope_id: "1", reporting_timezone: "UTC", source_reference: "d".repeat(64), snapshot: "a".repeat(64), from_date: "2026-01-01", to_date: "2026-12-31", days: [], provenance: reportFixture().provenance, warnings: [] };
}
