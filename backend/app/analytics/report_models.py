"""Calendar reports: quantities, coverage, identities and sources."""

from datetime import date, datetime
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.analytics.analysis_models import ReturnReason
from app.analytics.readiness import AnalyticsReadiness
from app.analytics.style_models import (
    NullReason,
    PublicationDay,
    SourceCompleteness,
    ValueState,
)

type CalendarCycle = Literal["week", "month", "quarter", "year"]
type ReportCycle = CalendarCycle | Literal["custom"]
type StableId = Annotated[str, Field(pattern=r"^[1-9][0-9]*$")]
MAX_COMPARISON_PERIODS = 30


class ReportModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AvailabilityPublication(ReportModel):
    dataset_id: str
    version_id: str
    publication_revision: int


class AvailabilityDay(ReportModel):
    date: date
    business_report: AvailabilityPublication | None
    return_report: AvailabilityPublication | None


class SourceAvailability(ReportModel):
    first_published_date: date | None
    latest_published_date: date | None
    published_report_count: int
    published_days_in_selection: int


class AvailabilityReadiness(AnalyticsReadiness):
    scope: Literal["site_prerequisites"]


class SalesAvailabilityResponse(ReportModel):
    schema_version: Literal["clsen-sales-availability-v1"]
    site_id: str
    site_code: str
    report_source_scope_id: str | None
    source_scope_state: Literal["confirmed", "missing", "ambiguous"]
    reporting_timezone: str
    queried_at: datetime
    readiness: AvailabilityReadiness
    source_availability: dict[
        Literal["business_report", "return_report"], SourceAvailability
    ]
    from_date: date
    to_date: date
    snapshot: str
    days: list[AvailabilityDay]
    page: int
    page_size: int
    total_days: int
    has_more: bool
    next_page: int | None
    supported_cycles: list[CalendarCycle]
    notes: list[str]

    @model_validator(mode="after")
    def complete_directory(self) -> Self:
        if set(self.source_availability) != {"business_report", "return_report"}:
            raise ValueError("both report sources are required")
        if self.next_page != (self.page + 1 if self.has_more else None):
            raise ValueError("inconsistent availability pagination")
        return self


class SalesReportQuery(ReportModel):
    cycle: ReportCycle = "week"
    anchor_date: date
    as_of: date | None = None
    from_date: date | None = Field(default=None, exclude_if=lambda value: value is None)
    to_date: date | None = Field(default=None, exclude_if=lambda value: value is None)
    comparison: Literal["previous", "year_over_year", "none"] = "previous"
    comparison_modes: list[Literal["previous", "year_over_year"]] | None = Field(
        default=None,
        max_length=2,
        description=(
            "Baseline modes; omitted keeps legacy comparison. "
            "Empty disables mode baselines."
        ),
    )
    comparison_dates: list[date] | None = Field(
        default=None,
        max_length=MAX_COMPARISON_PERIODS,
        description=(
            "Earlier same-cycle dates; overlaps deduplicate and elapsed days align. "
            "At most thirty modes and dates combined, excluding the current period."
        ),
    )
    trend_periods: int = Field(default=6, ge=1, le=12)
    style_ids: list[StableId] | None = Field(default=None, min_length=1, max_length=50)
    sku_ids: list[StableId] | None = Field(default=None, min_length=1, max_length=50)
    dimension: Literal["style", "sku"] = "style"
    return_basis: Literal["event_date", "report_date"] = "event_date"
    ranking_limit: int = Field(default=5, ge=1, le=50)
    include_inactive: bool = False
    include_reason_rankings: bool = Field(
        default=False,
        exclude_if=lambda value: not value,
        description=(
            "Opt in to per-reason object rankings over the entire selected population. "
            "Brief output requires reasons and entities or rankings sections."
        ),
    )
    entity_trend: bool = False
    include_return_sales_ratio: bool = Field(
        default=False,
        exclude_if=lambda value: not value,
        description="Opt in to period returns / units, not a final cohort rate.",
    )
    entity_periods: Literal["all", "comparison"] = Field(
        default="all",
        exclude_if=lambda value: value == "all",
        description=(
            "comparison keeps entity current/baseline facts; root trends remain."
        ),
    )
    breakdown: Literal["day", "week", "month", "quarter"] | None = Field(
        default=None,
        exclude_if=lambda value: value is None,
        description=(
            "Optional non-overlapping buckets inside the current period, "
            "clipped to its actual bounds. Do not add to the current total."
        ),
    )
    trend_basis: Literal["calendar", "same_elapsed"] = "calendar"
    sections: list[
        Literal["summary", "comparisons", "trend", "rankings", "reasons", "entities"]
    ] = Field(default=["summary"], min_length=1, max_length=6)
    expected_source: Annotated[str | None, Field(pattern=r"^[0-9a-f]{64}$")] = None
    view: Literal[
        "report", "entities", "sources", "calendar", "brief", "quality", "ranking"
    ] = "report"
    quality_filter: Literal["all", "missing", "unmapped", "excluded"] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    page: int = Field(default=1, ge=1, le=10000)
    page_size: int = Field(default=50, ge=1, le=100)
    expected_snapshot: Annotated[str | None, Field(pattern=r"^[0-9a-f]{64}$")] = None
    ranking_by: Literal["returns", "reason", "units"] = Field(
        default="returns", exclude_if=lambda value: value == "returns"
    )
    reason_code: str | None = Field(
        default=None, exclude_if=lambda value: value is None
    )

    @model_validator(mode="after")
    def selection(self) -> Self:
        if self.view != "ranking" and (
            self.ranking_by != "returns" or self.reason_code is not None
        ):
            raise ValueError("ranking selectors require view=ranking")
        if self.ranking_by != "reason" and self.reason_code is not None:
            raise ValueError("reason_code requires ranking_by=reason")
        if self.quality_filter is not None and self.view != "quality":
            raise ValueError("quality_filter requires view=quality")
        if self.cycle == "custom":
            if self.from_date is None or self.to_date is None:
                raise ValueError("custom periods require from_date and to_date")
            if not 0 <= (self.to_date - self.from_date).days < 366:
                raise ValueError("custom periods must contain 1 to 366 days")
            self.anchor_date = self.to_date
        elif self.from_date is not None or self.to_date is not None:
            raise ValueError("explicit date bounds require cycle=custom")
        if self.comparison_modes is not None:
            self.comparison = (
                self.comparison_modes[0] if self.comparison_modes else "none"
            )
        if len(self.sections) != len(set(self.sections)):
            raise ValueError("duplicate report sections")
        for ids in (self.style_ids, self.sku_ids):
            if ids is not None and len(ids) != len(set(ids)):
                raise ValueError("duplicate entity selectors")
        for selected in (self.comparison_modes, self.comparison_dates):
            if selected is not None and len(selected) != len(set(selected)):
                raise ValueError("duplicate comparison selectors")
        modes = self.comparison_modes
        count = len(modes) if modes is not None else int(self.comparison != "none")
        if count + len(self.comparison_dates or []) > MAX_COMPARISON_PERIODS:
            raise ValueError("at most thirty comparison periods are allowed")
        if self.view == "entities" and not (self.style_ids or self.sku_ids):
            raise ValueError("entity comparison requires an explicit selection")
        return self


class ReportWindow(ReportModel):
    period_id: str
    label: str
    from_date: date
    to_date: date
    calendar_to_date: date
    is_open: bool
    is_full_calendar_period: bool


class ReportValues(ReportModel):
    units: int | None
    returns: int | None


class ReportMetricQuality(ReportModel):
    value_state: ValueState | Literal["identity_unmapped"]
    null_reason: NullReason | Literal["identity_unmapped"] | None
    is_partial: bool
    observed_days: int
    expected_days: int
    source_completeness: SourceCompleteness


class ReportQuality(ReportModel):
    units: ReportMetricQuality
    returns: ReportMetricQuality


class ReportFacts(ReportModel):
    values: ReportValues
    quality: ReportQuality
    return_reasons: list[ReturnReason]

    @model_validator(mode="after")
    def quantity_conservation(self) -> Self:
        if len({r.code for r in self.return_reasons}) != len(self.return_reasons):
            raise ValueError("duplicate reason codes")
        if (
            self.values.returns is not None
            and sum(r.quantity for r in self.return_reasons) != self.values.returns
        ):
            raise ValueError("return reasons do not reconcile")
        for name in ("units", "returns"):
            quality = getattr(self.quality, name)
            value = getattr(self.values, name)
            numeric = quality.value_state in {"observed", "zero"}
            if numeric != (value is not None) or numeric != (
                quality.null_reason is None
            ):
                raise ValueError("quantity and quality disagree")
        return self


class PeriodCoverage(ReportModel):
    published_days: int
    expected_days: int
    missing_dates: list[date]


class ReportPeriod(ReportModel):
    window: ReportWindow
    facts: ReportFacts
    coverage: dict[Literal["business_report", "return_report"], PeriodCoverage]


class MetricComparison(ReportModel):
    observed_difference: int | None
    change_ratio: str | None
    comparable: bool
    limitations: list[str]


class PeriodComparison(ReportModel):
    current_period_id: str
    baseline_period_id: str
    alignment: Literal[
        "full_calendar_periods", "same_elapsed_days", "custom_equal_days"
    ]
    equal_days: bool
    units: MetricComparison
    returns: MetricComparison


class ReportReturnSalesRatio(ReportModel):
    """Observed period returns / units; never an order-cohort final return rate."""

    value: str | None
    returns: int | None
    units: int | None
    is_partial: bool
    null_reason: Literal["quantity_missing", "zero_sales"] | None


class ReportEntity(ReportModel):
    entity_id: str
    style_id: str
    sku_id: str | None
    style_code: str
    label: str
    standard_color: str | None
    standard_size: str | None
    status: str
    selected_sku_count: int
    mapped_sku_count: int
    periods: dict[str, ReportFacts]
    comparison: PeriodComparison | None
    comparisons: list[PeriodComparison] = Field(default_factory=list)
    return_sales_ratio: ReportReturnSalesRatio | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class RankingEntry(ReportModel):
    entity_id: str
    rank: int


class QuantityRanking(ReportModel):
    metric: Literal["units", "returns"]
    direction: Literal["asc", "desc"]
    entries: list[RankingEntry]
    total_eligible: int
    excluded_count: int
    has_more: bool
    cutoff_tie_count: int
    includes_zero: Literal[True] = True
    population: Literal["catalog_members_with_approved_mapping"] = (
        "catalog_members_with_approved_mapping"
    )


class ReportReasonRanking(ReportModel):
    code: str | None
    label: str
    ranking: QuantityRanking


class ReportProvenance(ReportModel):
    catalog_version_id: str
    catalog_version: int
    return_dedup_snapshot_id: str
    site_config_version_id: str
    publication_members_digest: str
    publication_member_count: int
    published_member_count: int
    consistent_as_of: datetime
    latest_business_report_date: date | None
    latest_return_report_date: date | None
    fact_basis: Literal["current"] = "current"


class ReportCalendarDay(ReportModel):
    date: date
    values: ReportValues
    quality: ReportQuality
    business_published: bool
    return_published: bool


class SalesReportCalendarResponse(ReportModel):
    schema_version: Literal["clsen-sales-calendar-v1"] = "clsen-sales-calendar-v1"
    site_id: str
    report_source_scope_id: str
    reporting_timezone: str
    as_of: date
    snapshot: str
    source_reference: str
    window: ReportWindow
    provenance: ReportProvenance
    days: list[ReportCalendarDay] = Field(max_length=366)


class SalesReportResponse(ReportModel):
    schema_version: Literal["clsen-sales-report-v1"] = "clsen-sales-report-v1"
    site_id: str
    site_code: str
    report_source_scope_id: str
    reporting_timezone: str
    as_of: date
    snapshot: str
    source_reference: str | None = None
    query: SalesReportQuery
    current_period_id: str
    baseline_period_id: str | None
    trend_period_ids: list[str]
    breakdown_period_ids: list[str] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    periods: list[ReportPeriod]
    comparison: PeriodComparison | None
    comparisons: list[PeriodComparison] = Field(default_factory=list)
    entities: list[ReportEntity]
    rankings: dict[
        Literal["highest_units", "lowest_units", "highest_returns"], QuantityRanking
    ]
    selected_entity_count: int
    reason_rankings: list[ReportReasonRanking] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    site_quality: dict[str, int | str]
    platform_identity_review: dict[str, Any] | None
    provenance: ReportProvenance
    warnings: list[str]
    return_sales_ratio: ReportReturnSalesRatio | None = Field(
        default=None, exclude_if=lambda value: value is None
    )

    @model_validator(mode="after")
    def consistent_references(self) -> Self:
        ids = {p.window.period_id for p in self.periods}
        if len(ids) != len(self.periods) or self.current_period_id not in ids:
            raise ValueError("report period identity is inconsistent")
        if self.baseline_period_id is not None and self.baseline_period_id not in ids:
            raise ValueError("missing baseline")
        if set(self.trend_period_ids) - ids:
            raise ValueError("missing trend period")
        if (
            len(set(self.breakdown_period_ids)) != len(self.breakdown_period_ids)
            or set(self.breakdown_period_ids) - ids
        ):
            raise ValueError("missing or duplicate breakdown period")
        baselines = [item.baseline_period_id for item in self.comparisons]
        if len(baselines) != len(set(baselines)) or any(
            item.baseline_period_id not in ids
            or item.current_period_id != self.current_period_id
            for item in self.comparisons
        ):
            raise ValueError("comparison references are inconsistent")
        if self.comparisons and self.comparison != self.comparisons[0]:
            raise ValueError("legacy comparison must reference the first comparison")
        if any(
            set(p.coverage) != {"business_report", "return_report"}
            for p in self.periods
        ):
            raise ValueError("both period coverages are required")
        entities = {e.entity_id for e in self.entities}
        if len(entities) != len(self.entities) or any(
            set(e.periods) - ids for e in self.entities
        ):
            raise ValueError("entity periods are inconsistent")
        if any(
            item.baseline_period_id not in entity.periods
            or item.current_period_id != self.current_period_id
            for entity in self.entities
            for item in entity.comparisons
        ):
            raise ValueError("entity comparison references are inconsistent")
        if set(self.rankings) != {"highest_units", "lowest_units", "highest_returns"}:
            raise ValueError("all quantity rankings are required")
        for ranking in self.rankings.values():
            if {e.entity_id for e in ranking.entries} - entities:
                raise ValueError("ranking references missing entity")
        if self.reason_rankings is not None:
            if len({item.code for item in self.reason_rankings}) != len(
                self.reason_rankings
            ):
                raise ValueError("duplicate reason rankings")
            for item in self.reason_rankings:
                if {entry.entity_id for entry in item.ranking.entries} - entities:
                    raise ValueError("reason ranking references missing entity")
        return self


class ReportRankingItem(ReportModel):
    entity_id: str
    style_id: str
    style_code: str
    sku_id: str | None
    standard_color: str | None
    standard_size: str | None
    quantity: int = Field(ge=0)
    total_returns: int | None = Field(ge=0)
    is_partial: bool
    return_reasons: list[ReturnReason]
    return_sales_ratio: ReportReturnSalesRatio | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class SalesReportRankingResponse(ReportModel):
    schema_version: Literal["clsen-sales-report-ranking-v1"] = (
        "clsen-sales-report-ranking-v1"
    )
    site_id: str
    report_source_scope_id: str
    source_reference: str
    snapshot: str
    window: ReportWindow
    ranking_by: Literal["returns", "reason", "units"]
    reason_code: str | None
    items: list[ReportRankingItem]
    page: int
    page_size: int
    total_items: int
    excluded_count: int
    has_more: bool
    next_page: int | None


class SalesReportSourcesResponse(ReportModel):
    schema_version: Literal["clsen-sales-report-sources-v1"] = (
        "clsen-sales-report-sources-v1"
    )
    site_id: str
    report_source_scope_id: str
    snapshot: str
    source_reference: str
    provenance: ReportProvenance
    items: list[PublicationDay]
    page: int
    page_size: int
    total_items: int
    has_more: bool
    next_page: int | None


class SalesReportBriefQuery(SalesReportQuery):
    view: Literal["brief"] = "brief"


class BriefPeriod(ReportModel):
    window: ReportWindow
    values: ReportValues
    quality: ReportQuality
    coverage: dict[Literal["business_report", "return_report"], PeriodCoverage]

    @model_validator(mode="after")
    def valid_values(self) -> Self:
        for metric in ("units", "returns"):
            quality = getattr(self.quality, metric)
            numeric = quality.value_state in {"observed", "zero"}
            if numeric != (getattr(self.values, metric) is not None) or numeric != (
                quality.null_reason is None
            ):
                raise ValueError("brief quantity and quality disagree")
        return self


class SalesReportBriefResponse(ReportModel):
    schema_version: Literal["clsen-sales-brief-v1"] = "clsen-sales-brief-v1"
    site_id: str
    site_code: str
    report_source_scope_id: str
    reporting_timezone: str
    as_of: date
    snapshot: str
    source_reference: str
    query: SalesReportQuery
    current_period_id: str
    periods: list[BriefPeriod]
    comparisons: list[PeriodComparison]
    trend_period_ids: list[str]
    breakdown_period_ids: list[str] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    rankings: dict[
        Literal["highest_units", "lowest_units", "highest_returns"], QuantityRanking
    ]
    selected_entity_count: int
    returned_entity_count: int
    reason_rankings: list[ReportReasonRanking] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    entity_scope: Literal["none", "selection", "ranking_members"]
    entities: list[ReportEntity]
    reasons: dict[str, list[ReturnReason]]
    site_quality: dict[str, int | str]
    provenance: ReportProvenance
    warnings: list[str]
    return_sales_ratio: ReportReturnSalesRatio | None = Field(
        default=None, exclude_if=lambda value: value is None
    )

    @model_validator(mode="after")
    def consistent_sections(self) -> Self:
        ids = {p.window.period_id for p in self.periods}
        if len(ids) != len(self.periods) or self.current_period_id not in ids:
            raise ValueError("brief periods must be unique and include current")
        if (set(self.trend_period_ids) | set(self.breakdown_period_ids)) - ids or any(
            c.current_period_id != self.current_period_id
            or c.baseline_period_id not in ids
            for c in self.comparisons
        ):
            raise ValueError("brief references missing periods")
        if (
            self.returned_entity_count != len(self.entities)
            or (self.entity_scope == "none" and self.entities)
            or (
                self.entity_scope == "selection"
                and self.returned_entity_count != self.selected_entity_count
            )
        ):
            raise ValueError("brief entity scope and counts disagree")
        entities = {e.entity_id for e in self.entities}
        if (
            len(entities) != len(self.entities)
            or any(set(e.periods) - ids for e in self.entities)
            or any(
                entry.entity_id not in entities
                for rank in self.rankings.values()
                for entry in rank.entries
            )
        ):
            raise ValueError("brief references missing entities")
        if set(self.reasons) - ids:
            raise ValueError("brief reasons reference missing periods")
        if self.reason_rankings is not None and (
            len({item.code for item in self.reason_rankings})
            != len(self.reason_rankings)
            or any(
                entry.entity_id not in entities
                for item in self.reason_rankings
                for entry in item.ranking.entries
            )
        ):
            raise ValueError("brief reason rankings reference missing entities")
        for period in self.periods:
            reasons = self.reasons.get(period.window.period_id)
            if reasons is not None and (
                len({r.code for r in reasons}) != len(reasons)
                or (
                    period.values.returns is not None
                    and sum(r.quantity for r in reasons) != period.values.returns
                )
            ):
                raise ValueError("brief reasons do not reconcile")
        return self


class ReportQualityItem(ReportModel):
    kind: Literal["missing", "unmapped", "excluded"]
    key: str
    label: str
    reasons: list[str]
    report_type: Literal["business_report", "return_report"] | None = None
    report_date: date | None = None
    entity_id: str | None = None
    style_id: str | None = None
    sku_id: str | None = None
    standard_color: str | None = None
    standard_size: str | None = None


class SalesReportQualityResponse(ReportModel):
    schema_version: Literal["clsen-sales-report-quality-v1"] = (
        "clsen-sales-report-quality-v1"
    )
    site_id: str
    report_source_scope_id: str
    source_reference: str
    snapshot: str
    query: SalesReportQuery
    window: ReportWindow
    provenance: ReportProvenance
    selected_entity_count: int
    counts: dict[str, int]
    site_quality: dict[str, int | str]
    return_event_completeness: SourceCompleteness
    items: list[ReportQualityItem]
    page: int
    page_size: int
    total_items: int
    has_more: bool
    next_page: int | None
    notes: list[str]

    @model_validator(mode="after")
    def valid_pagination(self) -> Self:
        if self.next_page != (self.page + 1 if self.has_more else None):
            raise ValueError("inconsistent quality pagination")
        if len({item.key for item in self.items}) != len(self.items):
            raise ValueError("duplicate quality items")
        return self
