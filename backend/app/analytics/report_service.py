"""Deterministic calendar windows, comparable quantities and bounded ranks."""

import calendar
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal, cast

from app.analytics.analysis_models import AnalysisPeriod
from app.analytics.analysis_service import period_start
from app.analytics.report_models import (
    MetricComparison,
    PeriodComparison,
    QuantityRanking,
    RankingEntry,
    ReportCycle,
    ReportFacts,
    ReportQuality,
    ReportReturnSalesRatio,
    ReportValues,
    ReportWindow,
    SalesReportQuery,
)


def calendar_bounds(day: date, cycle: ReportCycle) -> tuple[date, date]:
    if cycle == "custom":
        raise ValueError("custom periods require explicit bounds")
    start = period_start(day, cycle)
    if cycle == "week":
        end = start + timedelta(days=6)
    else:
        last_month = (
            start.month
            if cycle == "month"
            else start.month + 2
            if cycle == "quarter"
            else 12
        )
        end = date(
            start.year, last_month, calendar.monthrange(start.year, last_month)[1]
        )
    return start, end


def period_label(start: date, cycle: ReportCycle) -> str:
    if cycle == "week":
        iso = start.isocalendar()
        return f"{iso.year}-W{iso.week:02d}"
    if cycle == "month":
        return start.strftime("%Y-%m")
    if cycle == "quarter":
        return f"{start.year}-Q{(start.month - 1) // 3 + 1}"
    return str(start.year)


type Alignment = Literal[
    "full_calendar_periods", "same_elapsed_days", "custom_equal_days"
]
type QuantityMetric = Literal["units", "returns"]


def comparison_windows(
    query: SalesReportQuery, current: ReportWindow
) -> list[ReportWindow]:
    """Canonical, deduplicated baselines; all align to the current elapsed window."""
    if query.cycle == "custom":
        return custom_comparison_windows(query, current)
    modes = query.comparison_modes
    if modes is None:
        modes = [] if query.comparison == "none" else [query.comparison]
    starts: list[tuple[date, date]] = []
    start = current.from_date
    for mode in modes:
        if mode == "previous" or query.cycle == "year":
            first, last = calendar_bounds(start - timedelta(days=1), query.cycle)
        elif query.cycle == "week":
            iso = start.isocalendar()
            try:
                first = date.fromisocalendar(iso.year - 1, iso.week, 1)
            except ValueError:
                first = date.fromisocalendar(iso.year - 1, 52, 1)
            last = first + timedelta(days=6)
        else:
            first, last = calendar_bounds(
                start.replace(year=start.year - 1), query.cycle
            )
        starts.append((first, last))
    for anchor in query.comparison_dates or []:
        first, last = calendar_bounds(anchor, query.cycle)
        if first >= start:
            raise ValueError("comparison periods must precede the current period")
        starts.append((first, last))
    result: dict[str, ReportWindow] = {}
    for first, calendar_end in starts:
        last = (
            calendar_end
            if current.is_full_calendar_period
            else min(calendar_end, first + (current.to_date - current.from_date))
        )
        key = f"{first.isoformat()}:{last.isoformat()}"
        result.setdefault(
            key,
            ReportWindow(
                period_id=key,
                label=period_label(first, query.cycle),
                from_date=first,
                to_date=last,
                calendar_to_date=calendar_end,
                is_open=False,
                is_full_calendar_period=last == calendar_end,
            ),
        )
    return list(result.values())


def report_windows(
    query: SalesReportQuery, today: date
) -> tuple[list[ReportWindow], str, str | None, list[str], Alignment]:
    cutoff = query.as_of or today
    if cutoff > today:
        raise ValueError("as_of cannot be in the future")
    if query.cycle == "custom":
        return custom_report_windows(query, cutoff)
    start, end = calendar_bounds(query.anchor_date, query.cycle)
    if start > cutoff:
        raise ValueError("the selected period has not started")
    end = min(end, cutoff)
    windows: dict[str, ReportWindow] = {}

    def window(first: date, last: date, calendar_end: date) -> str:
        key = f"{first.isoformat()}:{last.isoformat()}"
        windows.setdefault(
            key,
            ReportWindow(
                period_id=key,
                label=period_label(first, query.cycle),
                from_date=first,
                to_date=last,
                calendar_to_date=calendar_end,
                is_open=calendar_end > cutoff,
                is_full_calendar_period=last == calendar_end,
            ),
        )
        return key

    _, current_calendar_end = calendar_bounds(start, query.cycle)
    current = window(start, end, current_calendar_end)
    baseline = None
    alignment: Alignment = (
        "full_calendar_periods" if end == current_calendar_end else "same_elapsed_days"
    )
    comparisons = comparison_windows(query, windows[current])
    for item in comparisons:
        windows.setdefault(item.period_id, item)
    baseline = comparisons[0].period_id if comparisons else None
    trend: list[str] = []
    first, last = start, current_calendar_end
    for index in range(query.trend_periods):
        trend_end = min(last, cutoff)
        if query.trend_basis == "same_elapsed" and end < current_calendar_end:
            trend_end = min(trend_end, first + (end - start))
        trend.append(window(first, trend_end, last))
        if index + 1 < query.trend_periods:
            first, last = calendar_bounds(first - timedelta(days=1), query.cycle)
    trend.reverse()
    return (
        sorted(windows.values(), key=lambda value: (value.from_date, value.to_date)),
        current,
        baseline,
        trend,
        alignment,
    )


def custom_window(start: date, end: date) -> ReportWindow:
    return ReportWindow(
        period_id=f"{start.isoformat()}:{end.isoformat()}",
        label=f"{start.isoformat()} ~ {end.isoformat()}",
        from_date=start,
        to_date=end,
        calendar_to_date=end,
        is_open=False,
        is_full_calendar_period=False,
    )


def breakdown_windows(
    query: SalesReportQuery, current: ReportWindow
) -> list[ReportWindow]:
    """Partition only the current observed window, without expanding its sources."""
    if query.breakdown is None:
        return []
    result = []
    start = current.from_date
    while start <= current.to_date:
        if query.breakdown == "day":
            calendar_start = calendar_end = start
            label = start.isoformat()
        else:
            calendar_start, calendar_end = calendar_bounds(start, query.breakdown)
            label = period_label(calendar_start, query.breakdown)
        end = min(calendar_end, current.to_date)
        result.append(
            ReportWindow(
                period_id=f"{start.isoformat()}:{end.isoformat()}",
                label=label,
                from_date=start,
                to_date=end,
                calendar_to_date=calendar_end,
                is_open=current.is_open
                and end == current.to_date
                and end < calendar_end,
                is_full_calendar_period=start == calendar_start and end == calendar_end,
            )
        )
        start = end + timedelta(days=1)
    return result


def custom_comparison_windows(
    query: SalesReportQuery, current: ReportWindow
) -> list[ReportWindow]:
    first, last = current.from_date, current.to_date
    duration = last - first + timedelta(days=1)
    modes = query.comparison_modes
    if modes is None:
        modes = [] if query.comparison == "none" else [query.comparison]
    bounds: list[tuple[date, date]] = []
    for mode in modes:
        if mode == "previous":
            bounds.append((first - duration, first - timedelta(days=1)))
        else:

            def previous_year(day: date) -> date:
                return day.replace(
                    year=day.year - 1,
                    day=min(day.day, calendar.monthrange(day.year - 1, day.month)[1]),
                )

            bounds.append((previous_year(first), previous_year(last)))
    bounds.extend(
        (start, start + duration - timedelta(days=1))
        for start in query.comparison_dates or []
    )
    result: dict[str, ReportWindow] = {}
    for start, end in bounds:
        if end >= first:
            raise ValueError("comparison windows cannot overlap the current range")
        window = custom_window(start, end)
        result.setdefault(window.period_id, window)
    return list(result.values())


def custom_report_windows(
    query: SalesReportQuery, cutoff: date
) -> tuple[list[ReportWindow], str, str | None, list[str], Alignment]:
    assert query.from_date is not None and query.to_date is not None
    first, last = query.from_date, query.to_date
    if last > cutoff:
        raise ValueError("custom periods cannot exceed as_of")
    duration = last - first + timedelta(days=1)
    current = custom_window(first, last)
    baselines = comparison_windows(query, current)
    windows = {item.period_id: item for item in [current, *baselines]}
    trend = []
    for index in reversed(range(query.trend_periods)):
        item = custom_window(first - duration * index, last - duration * index)
        windows.setdefault(item.period_id, item)
        trend.append(item.period_id)
    return (
        sorted(windows.values(), key=lambda value: (value.from_date, value.to_date)),
        current.period_id,
        baselines[0].period_id if baselines else None,
        trend,
        "custom_equal_days",
    )


def report_facts(period: AnalysisPeriod) -> ReportFacts:
    metrics = period.metrics
    return ReportFacts(
        values=ReportValues(
            units=cast(int | None, metrics.units.value),
            returns=cast(int | None, metrics.returns.value),
        ),
        quality=ReportQuality(
            **{
                key: getattr(metrics, key).model_dump(
                    exclude={"value", "numerator", "denominator"}
                )
                for key in ("units", "returns")
            }
        ),
        return_reasons=period.return_reasons,
    )


def return_sales_ratio(facts: ReportFacts) -> ReportReturnSalesRatio:
    units, returns = facts.values.units, facts.values.returns
    partial = any(
        quality.is_partial or quality.source_completeness != "complete"
        for quality in (facts.quality.units, facts.quality.returns)
    )
    value = None
    reason: Literal["quantity_missing", "zero_sales"] | None = None
    if units is None or returns is None:
        reason = "quantity_missing"
    elif units <= 0:
        reason = "zero_sales"
    else:
        value = format(
            (Decimal(returns) / Decimal(units)).quantize(
                Decimal("0.000001"), rounding=ROUND_HALF_UP
            ),
            "f",
        )
    return ReportReturnSalesRatio(
        value=value,
        units=units,
        returns=returns,
        is_partial=partial,
        null_reason=reason,
    )


def compare_periods(
    current: ReportWindow,
    baseline: ReportWindow,
    values: dict[str, ReportFacts],
    alignment: Alignment,
    *,
    identity_partial: bool = False,
) -> PeriodComparison:
    equal_days = (current.to_date - current.from_date) == (
        baseline.to_date - baseline.from_date
    )
    changes = {}
    for metric in ("units", "returns"):
        present, previous = values[current.period_id], values[baseline.period_id]
        a, b = getattr(present.values, metric), getattr(previous.values, metric)
        qa, qb = getattr(present.quality, metric), getattr(previous.quality, metric)
        limitations = []
        if a is None or b is None:
            limitations.append("quantity_missing")
        if (
            qa.is_partial
            or qb.is_partial
            or qa.source_completeness != "complete"
            or qb.source_completeness != "complete"
        ):
            limitations.append("source_incomplete_or_indeterminate")
        if identity_partial:
            limitations.append("identity_mapping_incomplete")
        if alignment in {"same_elapsed_days", "custom_equal_days"} and not equal_days:
            limitations.append("elapsed_window_shortened_by_calendar")
        comparable = not limitations
        delta = a - b if a is not None and b is not None else None
        ratio = None
        if comparable and b is not None and b > 0 and delta is not None:
            ratio = format(Decimal(delta) / Decimal(b), ".6f")
        elif b == 0:
            limitations.append("baseline_zero_ratio_undefined")
        changes[metric] = MetricComparison(
            observed_difference=delta,
            change_ratio=ratio,
            comparable=comparable,
            limitations=limitations,
        )
    return PeriodComparison(
        current_period_id=current.period_id,
        baseline_period_id=baseline.period_id,
        alignment=alignment,
        equal_days=equal_days,
        units=changes["units"],
        returns=changes["returns"],
    )


def quantity_ranking(
    entities: list[dict[str, Any]],
    *,
    metric: QuantityMetric,
    descending: bool,
    limit: int,
    include_inactive: bool,
) -> QuantityRanking:
    eligible = [
        entity
        for entity in entities
        if entity[metric] is not None
        and entity["mapped_sku_count"] > 0
        and (include_inactive or entity["status"] == "enabled")
    ]
    eligible.sort(
        key=lambda entity: (
            (-1 if descending else 1) * entity[metric],
            entity["entity_id"],
        )
    )
    entries = []
    rank = 0
    previous = None
    for index, entity in enumerate(eligible[:limit]):
        if index == 0 or entity[metric] != previous:
            rank = index + 1
        entries.append(RankingEntry(entity_id=entity["entity_id"], rank=rank))
        previous = entity[metric]
    cutoff_ties = (
        sum(entity[metric] == previous for entity in eligible[limit:]) if entries else 0
    )
    return QuantityRanking(
        metric=metric,
        direction="desc" if descending else "asc",
        entries=entries,
        total_eligible=len(eligible),
        excluded_count=len(entities) - len(eligible),
        has_more=len(eligible) > limit,
        cutoff_tie_count=cutoff_ties,
    )
