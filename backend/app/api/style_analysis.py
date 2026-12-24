"""Authenticated product analysis, shared by the page and the MCP adapter."""

from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Response

from app.analytics.analysis_models import (
    AnalysisDimension,
    Grain,
    ResultView,
    SalesAnalysisResponse,
    SalesRecordsResponse,
)
from app.analytics.analysis_projection import compact_analysis
from app.analytics.analysis_repository import (
    AnalysisRevisionConflict,
    AnalysisSkuNotFound,
    MySqlSalesAnalysisRepository,
)
from app.analytics.analysis_service import field_directory
from app.analytics.read_budget import analytics_read_slot
from app.analytics.return_comments import ReturnCommentsQuery, ReturnCommentsResponse
from app.analytics.return_comments_repository import MySqlReturnCommentsRepository
from app.analytics.style_models import FactBasis, ReturnBasis
from app.analytics.style_repository import StyleAnalyticsError
from app.api.catalog_common import CatalogEngine
from app.api.errors import ApiError
from app.api.style_analytics import (
    StyleContext,
    _analytics_error,
    _analytics_permissions,
    _date_range,
    _fact_parameters,
    _positive_integer,
    _Principal,
)

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get(
    "/return-comments",
    response_model=ReturnCommentsResponse,
    dependencies=[Depends(analytics_read_slot)],
)
def return_comments(
    _principal: _Principal,
    context: StyleContext,
    engine: CatalogEngine,
    response: Response,
    query: Annotated[ReturnCommentsQuery, Query()],
) -> ReturnCommentsResponse:
    _date_range(context, query.from_date, query.to_date)
    can_read_text = bool({"admin", "data_manager"} & set(context.principal_roles))
    response.headers["Cache-Control"] = "no-store"
    try:
        return MySqlReturnCommentsRepository(
            engine, report_source_scope_id=context.report_source_scope_id
        ).read(
            site_id=context.site_id,
            site_code=context.site_code,
            query=query,
            principal_binding=context.analytics_principal_binding,
            can_read_text=can_read_text,
        )
    except PermissionError as error:
        raise ApiError(
            403, "forbidden", "Comment text requires admin or data_manager."
        ) from error
    except AnalysisRevisionConflict as error:
        raise ApiError(
            409, error.code, "The note selection or sources changed; restart the read."
        ) from error
    except StyleAnalyticsError as error:
        raise _analytics_error(error) from error
    except ValueError as error:
        if str(error) != "response_too_large":
            raise
        raise ApiError(
            422, "response_too_large", "Narrow the selected note scope."
        ) from error


@router.get("/sales-records", response_model=SalesRecordsResponse)
def sales_records(
    _principal: _Principal,
    context: StyleContext,
    engine: CatalogEngine,
    response: Response,
    from_value: Annotated[date, Query(alias="from")],
    to_value: Annotated[date, Query(alias="to")],
    style_ids: Annotated[list[str] | None, Query(max_length=50)] = None,
    sku_ids: Annotated[list[str] | None, Query(max_length=50)] = None,
    fact_basis: FactBasis = "current",
    return_basis: ReturnBasis = "event_date",
    catalog_version: str | None = None,
    report_type: Literal["business_report", "return_report"] = "business_report",
    page: Annotated[int, Query(ge=1, le=10000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
    expected_snapshot: Annotated[str | None, Query(pattern=r"^[0-9a-f]{64}$")] = None,
) -> SalesRecordsResponse:
    start, end = _date_range(context, from_value, to_value)
    catalog, facts, returns = _fact_parameters(
        context=context,
        catalog_version=catalog_version,
        fact_basis=fact_basis,
        return_basis=return_basis,
    )
    selected_styles = tuple(
        int(_positive_integer(value, required=True) or 0) for value in style_ids or []
    )
    selected_skus = tuple(
        int(_positive_integer(value, required=True) or 0) for value in sku_ids or []
    )
    response.headers["Cache-Control"] = "no-store"
    try:
        result = MySqlSalesAnalysisRepository(
            engine, report_source_scope_id=context.report_source_scope_id
        ).records(
            site_id=context.site_id,
            site_code=context.site_code,
            from_date=start,
            to_date=end,
            style_ids=selected_styles,
            sku_ids=selected_skus,
            catalog_version_id=catalog,
            fact_basis=facts,
            return_basis=returns,
            report_type=report_type,
            page=page,
            page_size=page_size,
            expected_snapshot=expected_snapshot,
            principal_binding=context.analytics_principal_binding,
        )
    except AnalysisRevisionConflict as error:
        raise ApiError(
            409,
            error.code,
            "The selection or source versions changed; start a new read.",
        ) from error
    except StyleAnalyticsError as error:
        raise _analytics_error(error) from error
    if len(result.model_dump_json().encode()) > 1_048_576:
        raise ApiError(
            422, "analytics_response_too_large", "Select a smaller records page."
        )
    return result


@router.get("/analysis-fields")
def analysis_fields(
    _principal: _Principal, context: StyleContext, response: Response
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    return field_directory() | {
        "site_id": str(context.site_id),
        "site_code": context.site_code,
    }


@router.get(
    "/styles/{style_id}/analysis",
    response_model=SalesAnalysisResponse,
    dependencies=[Depends(analytics_read_slot)],
)
def sales_analysis(
    style_id: str,
    _principal: _Principal,
    context: StyleContext,
    engine: CatalogEngine,
    response: Response,
    from_value: Annotated[date, Query(alias="from")],
    to_value: Annotated[date, Query(alias="to")],
    sku_id: Annotated[str | None, Query()] = None,
    grain: Grain = "week",
    dimension: AnalysisDimension = "total",
    fact_basis: FactBasis = "current",
    return_basis: ReturnBasis = "event_date",
    catalog_version: str | None = None,
    include_source_fields: bool = False,
    report_type: Literal["business_report", "return_report"] = "business_report",
    page: Annotated[int, Query(ge=1, le=10000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
    expected_snapshot: Annotated[str | None, Query(pattern=r"^[0-9a-f]{64}$")] = None,
) -> SalesAnalysisResponse:
    start, end = _date_range(context, from_value, to_value)
    catalog, facts, returns = _fact_parameters(
        context=context,
        catalog_version=catalog_version,
        fact_basis=fact_basis,
        return_basis=return_basis,
    )
    parsed_style = _positive_integer(style_id, required=True)
    assert parsed_style is not None
    selected = _positive_integer(sku_id)
    response.headers["Cache-Control"] = "no-store"
    try:
        result = MySqlSalesAnalysisRepository(
            engine, report_source_scope_id=context.report_source_scope_id
        ).analysis(
            site_id=context.site_id,
            site_code=context.site_code,
            currency=context.currency_code,
            style_id=parsed_style,
            sku_id=selected,
            from_date=start,
            to_date=end,
            grain=grain,
            dimension=dimension,
            catalog_version_id=catalog,
            fact_basis=facts,
            return_basis=returns,
            include_source_fields=include_source_fields,
            report_type=report_type,
            page=page,
            page_size=page_size,
            expected_snapshot=expected_snapshot,
            principal_binding=context.analytics_principal_binding,
        )
    except AnalysisSkuNotFound as error:
        raise ApiError(
            404, error.code, "The SKU does not belong to this style and scope."
        ) from error
    except AnalysisRevisionConflict as error:
        raise ApiError(
            409,
            error.code,
            "The selection or source versions changed; start a new read.",
        ) from error
    except StyleAnalyticsError as error:
        raise _analytics_error(error) from error
    if len(result.model_dump_json().encode()) > 1_048_576:
        raise ApiError(
            422,
            "analytics_response_too_large",
            "Select a SKU, shorter period, coarser grain or smaller page.",
        )
    return result.model_copy(update={"permissions": _analytics_permissions(context)})


@router.get(
    "/styles/{style_id}/analysis-preview", dependencies=[Depends(analytics_read_slot)]
)
def sales_analysis_preview(
    result: Annotated[SalesAnalysisResponse, Depends(sales_analysis)],
    result_view: ResultView = "summary",
    include_auxiliary: bool = False,
    include_source_fields: bool = False,
) -> dict[str, Any]:
    if result_view == "breakdown" and result.dimension == "total":
        raise ApiError(
            422, "invalid_request", "Choose color, size or sku for breakdown."
        )
    return compact_analysis(
        result.model_dump(mode="json", by_alias=True),
        source_fields=include_source_fields,
        result_view=result_view,
        include_auxiliary=include_auxiliary,
    )
