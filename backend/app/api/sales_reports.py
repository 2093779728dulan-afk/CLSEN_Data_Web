"""Quantity-only availability and calendar reports, shared by UI and MCP."""

from datetime import date
from time import perf_counter
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Response

from app.analytics.analysis_repository import (
    AnalysisRevisionConflict,
    AnalysisSkuNotFound,
)
from app.analytics.read_budget import analytics_read_slot
from app.analytics.report_models import (
    SalesAvailabilityResponse,
    SalesReportBriefResponse,
    SalesReportCalendarResponse,
    SalesReportQualityResponse,
    SalesReportQuery,
    SalesReportRankingResponse,
    SalesReportResponse,
    SalesReportSourcesResponse,
)
from app.analytics.report_repository import MySqlSalesReportRepository, ReportRangeError
from app.analytics.style_repository import StyleAnalyticsError
from app.api.catalog_common import CatalogEngine
from app.api.errors import ApiError
from app.api.store_summary import router as store_summary_router
from app.api.style_analytics import (
    StyleContext,
    _analytics_error,
    _date_range,
    _Principal,
)

router = APIRouter(prefix="/api/dashboard", tags=["sales-reports"])
router.include_router(store_summary_router)


@router.get("/sales-availability", response_model=SalesAvailabilityResponse)
def sales_availability(
    principal: _Principal,
    context: StyleContext,
    engine: CatalogEngine,
    response: Response,
    from_value: Annotated[date | None, Query(alias="from")] = None,
    to_value: Annotated[date | None, Query(alias="to")] = None,
    page: Annotated[int, Query(ge=1, le=10000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 60,
    expected_snapshot: Annotated[str | None, Query(pattern=r"^[0-9a-f]{64}$")] = None,
) -> dict[str, Any]:
    start, end = _date_range(context, from_value, to_value)
    response.headers["Cache-Control"] = "no-store"
    try:
        return MySqlSalesReportRepository(
            engine, report_source_scope_id=context.report_source_scope_id
        ).availability(
            site_id=context.site_id,
            site_code=context.site_code,
            reporting_timezone=context.reporting_timezone,
            from_date=start,
            to_date=end,
            principal_binding=context.analytics_principal_binding,
            page=page,
            page_size=page_size,
            expected_snapshot=expected_snapshot,
        )
    except AnalysisRevisionConflict as error:
        raise ApiError(
            409,
            error.code,
            "The publication set changed; restart availability discovery.",
        ) from error
    except StyleAnalyticsError as error:
        raise _analytics_error(error) from error


@router.get(
    "/sales-report",
    response_model=SalesReportResponse
    | SalesReportSourcesResponse
    | SalesReportCalendarResponse
    | SalesReportQualityResponse
    | SalesReportBriefResponse
    | SalesReportRankingResponse,
    dependencies=[Depends(analytics_read_slot)],
)
def sales_report(
    query: Annotated[SalesReportQuery, Query()],
    principal: _Principal,
    context: StyleContext,
    engine: CatalogEngine,
    response: Response,
) -> Response:
    response.headers["Cache-Control"] = "no-store"
    timings: dict[str, float] = {}
    if query.page > 1 and query.view not in {"sources", "quality", "ranking"}:
        raise ApiError(
            422,
            "invalid_request",
            "Only source references, quality details and rankings are paginated.",
        )
    try:
        result = MySqlSalesReportRepository(
            engine, report_source_scope_id=context.report_source_scope_id
        ).report(
            site_id=context.site_id,
            site_code=context.site_code,
            reporting_timezone=context.reporting_timezone,
            query=query,
            principal_binding=context.analytics_principal_binding,
            timings=timings,
        )
    except AnalysisRevisionConflict as error:
        raise ApiError(
            409,
            error.code,
            "The selection or source versions changed; restart this report.",
        ) from error
    except AnalysisSkuNotFound as error:
        raise ApiError(
            404,
            error.code,
            "A selected SKU does not belong to this selection and scope.",
        ) from error
    except ReportRangeError as error:
        raise ApiError(
            422,
            "analytics_date_range_invalid",
            "The selected calendar period or as_of is invalid.",
        ) from error
    except StyleAnalyticsError as error:
        raise _analytics_error(error) from error
    if query.view == "brief" and isinstance(result, SalesReportResponse):
        from app.analytics.report_projection import brief_report

        output: (
            SalesReportResponse
            | SalesReportSourcesResponse
            | SalesReportCalendarResponse
            | SalesReportQualityResponse
            | SalesReportBriefResponse
            | SalesReportRankingResponse
        ) = brief_report(result)
    else:
        output = result
    started = perf_counter()
    encoded = output.model_dump_json().encode("utf-8")
    timings["serialize"] = (perf_counter() - started) * 1000
    if len(encoded) > 1_048_576:
        raise ApiError(
            422,
            "analytics_response_too_large",
            "Select fewer entities or periods, or a smaller ranking.",
        )
    response.headers["Server-Timing"] = ", ".join(
        f"{name};dur={elapsed:.2f}" for name, elapsed in timings.items()
    )
    return Response(
        encoded, media_type="application/json", headers=dict(response.headers)
    )
