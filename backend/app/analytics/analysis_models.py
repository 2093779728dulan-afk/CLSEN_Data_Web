"""Typed, bounded facts consumed by both the product page and MCP."""

from datetime import date
from typing import Final, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.analytics.style_models import (
    AnalyticsPermissions,
    AnalyticsProvenance,
    MetricValue,
    SafeSourceRef,
    SourceReportCoverage,
    StyleIdentity,
)

SCHEMA_VERSION: Final = "clsen-sales-analysis-v1"
type Grain = Literal["day", "week", "month", "quarter", "year"]
type AnalysisDimension = Literal["total", "color", "size", "sku"]
type ResultView = Literal["summary", "trend", "breakdown"]


class QuantityMetrics(BaseModel):
    model_config = ConfigDict(extra="forbid")
    units: MetricValue
    returns: MetricValue
    sessions: MetricValue
    conversion: MetricValue


class AnalysisVariant(BaseModel):
    sku_id: str
    standard_color: str
    standard_size: str
    internal_display_sku: str | None
    status: str
    seller_sku_aliases: list[SafeSourceRef]
    metrics: QuantityMetrics


class ReturnReason(BaseModel):
    code: str | None
    label: str
    label_status: Literal["mapped", "unknown_code", "missing"]
    quantity: int = Field(ge=0)
    share_of_observed_returns: str | None


class AnalysisGroup(BaseModel):
    key: str
    label: str
    sku_ids: list[str]
    metrics: QuantityMetrics
    additional_metrics: dict[str, MetricValue]
    return_reasons: list[ReturnReason]
    unresolved_return_rows: int = Field(ge=0)


class AnalysisPeriod(BaseModel):
    from_date: date
    to_date: date
    metrics: QuantityMetrics
    additional_metrics: dict[str, MetricValue]
    return_reasons: list[ReturnReason] = Field(default_factory=list)
    groups: list[AnalysisGroup] = Field(default_factory=list)


class ReportObservation(BaseModel):
    report_type: Literal["business_report", "return_report"]
    report_date: date
    sku_id: str
    source_key_id: str
    version_id: str
    values: dict[str, str | int | None]

    @model_validator(mode="after")
    def allowed_fields(self) -> Self:
        from app.analytics.analysis_sql import RETURN_SOURCE_FIELDS, SOURCE_FIELDS

        allowed = (
            SOURCE_FIELDS
            if self.report_type == "business_report"
            else RETURN_SOURCE_FIELDS
        )
        if set(self.values) - set(allowed):
            raise ValueError("source field is not exposed by quantity analysis")
        return self


class SalesSourceRecord(ReportObservation):
    style_id: str
    style_code: str
    standard_color: str
    standard_size: str
    reason_label: str | None = None


class SalesRecordsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    schema_version: Literal["clsen-sales-records-v1"] = "clsen-sales-records-v1"
    site_id: str
    site_code: str
    report_source_scope_id: str
    report_type: Literal["business_report", "return_report"]
    style_ids: list[str]
    sku_ids: list[str]
    observations: list[SalesSourceRecord]
    source_report_coverage: SourceReportCoverage
    provenance: AnalyticsProvenance
    snapshot: str
    unmapped_sku_count: int = Field(ge=0)
    platform_identity_state: str
    page: int
    page_size: int
    has_more: bool
    next_page: int | None

    @model_validator(mode="after")
    def bounded_records(self) -> Self:
        if self.next_page != (self.page + 1 if self.has_more else None):
            raise ValueError("inconsistent records pagination")
        if len(self.observations) > self.page_size or any(
            row.report_type != self.report_type
            or (self.style_ids and row.style_id not in self.style_ids)
            or (self.sku_ids and row.sku_id not in self.sku_ids)
            for row in self.observations
        ):
            raise ValueError("records exceed the selected scope")
        return self


class SalesAnalysisResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    schema_version: Literal["clsen-sales-analysis-v1"] = SCHEMA_VERSION
    site_id: str
    site_code: str
    report_source_scope_id: str
    style: StyleIdentity
    variants: list[AnalysisVariant]
    selected_sku_id: str | None
    grain: Grain
    dimension: AnalysisDimension = "total"
    week_starts_on: Literal["Monday"] = "Monday"
    snapshot: str
    summary: AnalysisPeriod
    periods: list[AnalysisPeriod]
    return_reasons: list[ReturnReason]
    reason_quantity_total: int = Field(ge=0)
    unresolved_return_rows: int = Field(ge=0)
    source_report_coverage: SourceReportCoverage
    provenance: AnalyticsProvenance
    permissions: AnalyticsPermissions
    platform_identity_review: dict[str, object] | None
    identity_link_status: Literal["requires_cross_system_confirmation"] = (
        "requires_cross_system_confirmation"
    )
    observations: list[ReportObservation]
    page: int
    page_size: int
    has_more: bool
    next_page: int | None
    warnings: list[str]

    @field_validator("platform_identity_review")
    @classmethod
    def quantity_review(
        cls, value: dict[str, object] | None
    ) -> dict[str, object] | None:
        pending = value.get("pending_metrics") if value is not None else None
        if value is not None and isinstance(pending, dict):
            value = value | {
                "pending_metrics": {
                    key: metric for key, metric in pending.items() if key != "sales"
                }
            }
        return value

    @model_validator(mode="after")
    def consistent_result(self) -> Self:
        if (
            sum(reason.quantity for reason in self.return_reasons)
            != self.reason_quantity_total
        ):
            raise ValueError("reason quantities do not reconcile")
        if len({r.code for r in self.return_reasons}) != len(self.return_reasons):
            raise ValueError("duplicate reason codes")
        if self.summary.metrics.returns.value not in {None, self.reason_quantity_total}:
            raise ValueError("reason total differs from summary")
        if self.next_page != (self.page + 1 if self.has_more else None):
            raise ValueError("pagination is inconsistent")
        if self.selected_sku_id is not None and {v.sku_id for v in self.variants} != {
            self.selected_sku_id
        }:
            raise ValueError("selected SKU and identity differ")
        return self
