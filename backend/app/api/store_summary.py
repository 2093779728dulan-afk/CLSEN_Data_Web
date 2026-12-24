# ruff: noqa: RUF001
"""Explicit multi-store web summaries; shared stock is counted by Java once."""

from dataclasses import replace
from datetime import date
from typing import Annotated, Any, Literal, Self, cast

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.orm import Session

from app.analytics.read_budget import analytics_read_slot
from app.analytics.report_models import SalesReportQuery, SalesReportResponse
from app.analytics.report_repository import MySqlSalesReportRepository, ReportRangeError
from app.analytics.style_repository import (
    AnalyticsCatalogRequired,
    AnalyticsReturnSnapshotRequired,
    StyleAnalyticsError,
)
from app.api.catalog_common import CatalogEngine
from app.api.dependencies import get_current_site_context, get_database_session
from app.api.errors import ApiError
from app.api.style_analytics import _analytics_error, _Principal
from app.auth.sessions import Principal
from app.production.client import production_request
from app.site_context import CurrentSiteContext
from app.stores import StoreContext, resolve_store_context

router = APIRouter()
_Session = Annotated[Session, Depends(get_database_session, scope="function")]
_Site = Annotated[CurrentSiteContext, Depends(get_current_site_context)]
StoreId = Annotated[int, Field(ge=1)]


class StoreSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    store_ids: list[StoreId] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def unique_stores(self) -> Self:
        if len(set(self.store_ids)) != len(self.store_ids):
            raise ValueError("店铺不能重复选择。")
        return self


class StoreReportSelection(StoreSelection):
    from_date: date
    to_date: date
    return_basis: Literal["event_date", "report_date"] = "event_date"

    @model_validator(mode="after")
    def valid_range(self) -> Self:
        if self.from_date > self.to_date or (self.to_date - self.from_date).days >= 366:
            raise ValueError("请选择不超过366天的完整起止范围。")
        return self


def _selected(
    db: Session, site: CurrentSiteContext, principal: Principal, ids: list[int]
) -> list[StoreContext]:
    # Validate the entire explicit selection before reading any facts.
    return [
        resolve_store_context(db, site_id=site.site_id, principal=principal, store_id=i)
        for i in ids
    ]


def observed_totals(items: list[dict[str, Any]]) -> dict[str, Any]:
    totals: dict[str, Any] = {}
    for metric in ("units", "returns"):
        facts = [i["period"]["facts"] for i in items if i["period"] is not None]
        known = [f["values"][metric] for f in facts if f["values"][metric] is not None]
        totals[metric] = {
            "observed_value": sum(known) if known else None,
            "stores_with_value": len(known),
            "selected_stores": len(items),
            "is_partial": len(known) != len(items)
            or any(
                f["quality"][metric]["is_partial"]
                or f["quality"][metric]["source_completeness"] != "complete"
                for f in facts
            ),
            "source_completeness": (
                "complete"
                if len(known) == len(items)
                and all(
                    f["quality"][metric]["source_completeness"] == "complete"
                    for f in facts
                )
                else "indeterminate"
            ),
        }
    return totals


@router.get("/store-sales-summary", dependencies=[Depends(analytics_read_slot)])
def store_sales_summary(
    query: Annotated[StoreReportSelection, Query()],
    db: _Session,
    site: _Site,
    principal: _Principal,
    engine: CatalogEngine,
    response: Response,
) -> dict[str, Any]:
    stores = _selected(db, site, principal, query.store_ids)
    db.rollback()
    db.close()
    report_query = SalesReportQuery(
        cycle="custom",
        anchor_date=query.to_date,
        as_of=query.to_date,
        from_date=query.from_date,
        to_date=query.to_date,
        trend_periods=1,
        comparison="none",
        comparison_modes=[],
        comparison_dates=[],
        dimension="style",
        include_inactive=True,
        return_basis=query.return_basis,
        view="brief",
        sections=["summary"],
    )
    items: list[dict[str, Any]] = []
    for store in stores:
        item: dict[str, Any] = {
            "store_id": str(store.store_id),
            "store_name": store.display_name,
            "report_source_scope_id": store.report_source_scope_id,
            "state": "uninitialized",
            "reason": "store_reports_uninitialized",
            "period": None,
            "snapshot": None,
            "source_reference": None,
            "provenance": None,
        }
        if store.report_source_scope_id is not None:
            try:
                report = MySqlSalesReportRepository(
                    engine, report_source_scope_id=store.report_source_scope_id
                ).report(
                    site_id=site.site_id,
                    site_code=site.site_code,
                    reporting_timezone=site.reporting_timezone,
                    query=report_query,
                    principal_binding=replace(
                        site, store_authorization_stamp=store.authorization_stamp
                    ).analytics_principal_binding,
                )
            except (AnalyticsCatalogRequired, AnalyticsReturnSnapshotRequired) as error:
                item["reason"] = (
                    "analytics_catalog_required"
                    if isinstance(error, AnalyticsCatalogRequired)
                    else "analytics_return_snapshot_required"
                )
            except ReportRangeError as error:
                raise ApiError(
                    422, "analytics_date_range_invalid", "查询日期范围无效。"
                ) from error
            except StyleAnalyticsError as error:
                raise _analytics_error(error) from error
            else:
                assert isinstance(report, SalesReportResponse)
                period = next(
                    p
                    for p in report.periods
                    if p.window.period_id == report.current_period_id
                )
                item.update(
                    state="available",
                    reason=None,
                    period=period.model_dump(mode="json"),
                    snapshot=report.snapshot,
                    source_reference=report.source_reference,
                    provenance=report.provenance.model_dump(mode="json"),
                    site_quality=report.site_quality,
                    warnings=report.warnings,
                )
        items.append(item)
    current = _selected(db, site, principal, query.store_ids)
    if [s.authorization_stamp for s in current] != [
        s.authorization_stamp for s in stores
    ]:
        raise ApiError(
            409, "store_summary_changed", "店铺授权或来源已变化，请重新读取整个汇总。"
        )
    response.headers["Cache-Control"] = "no-store"
    return {
        "site_id": str(site.site_id),
        "reporting_timezone": site.reporting_timezone,
        "from_date": query.from_date,
        "to_date": query.to_date,
        "return_basis": query.return_basis,
        "items": items,
        "totals": observed_totals(items),
        "consistency": "per_store_snapshot",
        "notes": [
            "各店分别保留读取截止和来源版本，不代表同一跨店时点。",
            "仅合计已观察数量；缺报和未初始化不补零，退销比不是同批最终退货率。",
        ],
    }


@router.get("/store-inventory-summary")
def store_inventory_summary(
    query: Annotated[StoreSelection, Query()],
    db: _Session,
    site: _Site,
    principal: _Principal,
    request: Request,
    response: Response,
) -> dict[str, Any]:
    stores = _selected(db, site, principal, query.store_ids)
    db.rollback()
    db.close()
    result = production_request(
        request.app.state.settings,
        replace(site, store_id=stores[0].store_id),
        "GET",
        "inventory/common-summary",
        query=[("store_ids", ",".join(str(s.store_id) for s in stores))],
    )
    response.headers["Cache-Control"] = "no-store"
    return cast(dict[str, Any], result)
