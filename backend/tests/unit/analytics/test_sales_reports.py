from datetime import date, timedelta
from itertools import pairwise
from typing import Any

import pytest
from app.analytics.report_models import (
    ReportCycle,
    ReportFacts,
    SalesReportQuery,
    SalesReportResponse,
)
from app.analytics.report_service import (
    calendar_bounds,
    compare_periods,
    comparison_windows,
    quantity_ranking,
    report_facts,
    report_windows,
)
from tests.unit.analytics.sales_analysis_samples import synthetic_analysis


def test_ranking_selectors_are_scoped_and_do_not_change_legacy_query_output() -> None:
    params: dict[str, Any] = {"anchor_date": date(2026, 12, 1)}
    old = SalesReportQuery(**params).model_dump(mode="json")
    assert "ranking_by" not in old and "reason_code" not in old
    assert (
        SalesReportQuery(**params, view="ranking", ranking_by="units").ranking_by
        == "units"
    )
    with pytest.raises(ValueError, match="reason_code requires"):
        SalesReportQuery(**params, view="ranking", ranking_by="units", reason_code="A")
    for code in (None, "", "QUALITY_UNACCEPTABLE", "unknown-code"):
        query = SalesReportQuery(
            **params, view="ranking", ranking_by="reason", reason_code=code
        )
        assert query.reason_code == code
    with pytest.raises(ValueError, match="ranking selectors"):
        SalesReportQuery(**params, ranking_by="reason")
    with pytest.raises(ValueError, match="reason_code requires"):
        SalesReportQuery(**params, view="ranking", reason_code="unknown")
    with pytest.raises(ValueError, match="explicit selection"):
        SalesReportQuery(**params, view="entities")


@pytest.mark.parametrize(
    ("cycle", "start", "end"),
    [
        ("week", date(2026, 12, 28), date(2027, 1, 3)),
        ("month", date(2027, 1, 1), date(2027, 1, 31)),
        ("quarter", date(2027, 1, 1), date(2027, 3, 31)),
        ("year", date(2027, 1, 1), date(2027, 12, 31)),
    ],
)
def test_calendar_bounds(cycle: ReportCycle, start: date, end: date) -> None:
    query = SalesReportQuery(cycle=cycle, anchor_date=date(2027, 1, 1))
    assert calendar_bounds(query.anchor_date, query.cycle) == (start, end)


def test_open_month_short_baseline_and_unique_period_references() -> None:
    query = SalesReportQuery(
        cycle="month", anchor_date=date(2024, 3, 31), as_of=date(2024, 3, 30)
    )
    windows, current, baseline, trend, alignment = report_windows(
        query, date(2024, 4, 2)
    )
    assert baseline is not None
    by_id = {item.period_id: item for item in windows}
    assert by_id[current].to_date == date(2024, 3, 30)
    assert by_id[baseline].to_date == date(2024, 2, 29)
    assert alignment == "same_elapsed_days"
    assert len(windows) == len(by_id)
    assert trend[-1] == current
    assert by_id[current].is_open
    facts = report_facts(synthetic_analysis().summary)
    values = {current: facts, baseline: facts}
    result = compare_periods(by_id[current], by_id[baseline], values, alignment)
    assert not result.units.comparable
    assert result.units.change_ratio is None
    assert "elapsed_window_shortened_by_calendar" in result.units.limitations


def test_iso_week_year_comparison_and_invalid_future() -> None:
    query = SalesReportQuery(
        cycle="week", anchor_date=date(2020, 12, 31), comparison="year_over_year"
    )
    windows, current, baseline, _, _ = report_windows(query, date(2026, 12, 3))
    assert baseline is not None
    by_id = {item.period_id: item for item in windows}
    assert by_id[current].from_date == date(2020, 12, 28)
    assert by_id[baseline].from_date == date(2019, 12, 23)
    for changed in (
        {"as_of": date(2026, 12, 4)},
        {"anchor_date": date(2027, 1, 1)},
    ):
        with pytest.raises(ValueError):
            report_windows(query.model_copy(update=changed), date(2026, 12, 3))


def test_comparison_retains_observed_difference_but_not_invented_ratio() -> None:
    windows, current, baseline, _, alignment = report_windows(
        SalesReportQuery(anchor_date=date(2026, 11, 23)), date(2026, 12, 3)
    )
    assert baseline is not None
    by_id = {item.period_id: item for item in windows}
    a = report_facts(synthetic_analysis().summary)
    b = a.model_copy(deep=True)
    a.quality.units.is_partial = False
    a.quality.units.source_completeness = "complete"
    b.quality.units.is_partial = False
    b.quality.units.source_completeness = "complete"
    b.values.units = 0
    result = compare_periods(
        by_id[current], by_id[baseline], {current: a, baseline: b}, alignment
    )
    assert result.units.observed_difference == a.values.units
    assert result.units.change_ratio is None
    assert "baseline_zero_ratio_undefined" in result.units.limitations
    b.values.units = None
    result = compare_periods(
        by_id[current], by_id[baseline], {current: a, baseline: b}, alignment
    )
    assert result.units.observed_difference is None
    assert not result.units.comparable
    assert sum(reason.quantity for reason in a.return_reasons) == a.values.returns
    assert "sales" not in a.model_dump_json()
    assert ReportFacts.model_validate(a.model_dump()) == a


def test_rankings_keep_true_zero_ties_and_exclude_unmapped_unknown_inactive() -> None:
    rows = [
        {
            "entity_id": str(index),
            "units": units,
            "mapped_sku_count": mapped,
            "status": status,
        }
        for index, (units, mapped, status) in enumerate(
            [
                (9, 1, "enabled"),
                (9, 1, "enabled"),
                (0, 1, "enabled"),
                (0, 0, "enabled"),
                (None, 1, "enabled"),
                (99, 1, "disabled"),
            ]
        )
    ]
    high = quantity_ranking(
        rows, metric="units", descending=True, limit=1, include_inactive=False
    )
    assert high.total_eligible == 3 and high.excluded_count == 3
    assert high.cutoff_tie_count == 1 and high.has_more
    low = quantity_ranking(
        rows, metric="units", descending=False, limit=5, include_inactive=False
    )
    assert [entry.entity_id for entry in low.entries] == ["2", "0", "1"]
    assert [entry.rank for entry in low.entries] == [1, 2, 2]


def test_multiple_baselines_share_unique_facts_and_align_short_months() -> None:
    query = SalesReportQuery(
        cycle="month",
        anchor_date=date(2024, 3, 30),
        as_of=date(2024, 3, 30),
        comparison_modes=["previous", "year_over_year"],
        comparison_dates=[date(2024, 1, 3), date(2024, 2, 20)],
    )
    windows, current, baseline, _, alignment = report_windows(query, date(2024, 4, 1))
    by_id = {item.period_id: item for item in windows}
    selected = comparison_windows(query, by_id[current])
    assert [p.from_date for p in selected] == [
        date(2024, 2, 1),
        date(2023, 3, 1),
        date(2024, 1, 1),
    ]
    assert [p.to_date.day for p in selected] == [29, 30, 30]
    assert baseline == selected[0].period_id
    assert len(windows) == len(by_id)
    assert all(p.period_id in by_id for p in selected)
    facts = report_facts(synthetic_analysis().summary)
    values = dict.fromkeys(by_id, facts)
    comparisons = [
        compare_periods(by_id[current], p, values, alignment) for p in selected
    ]
    assert not comparisons[0].equal_days
    assert comparisons[0].units.change_ratio is None
    assert all(c.current_period_id == current for c in comparisons)


def test_invalid_multi_comparison_selection() -> None:
    assert (
        SalesReportQuery(anchor_date=date(2026, 1, 1), comparison_modes=[]).comparison
        == "none"
    )
    for anchor in (date(2026, 11, 25), date(2026, 12, 1)):
        query = SalesReportQuery(
            anchor_date=date(2026, 11, 23), comparison_dates=[anchor]
        )
        with pytest.raises(ValueError, match="precede"):
            report_windows(query, date(2026, 12, 3))
    for selection in (
        {"comparison_modes": ["previous", "previous"]},
        {"comparison_dates": [date(2026, 1, 1)] * 2},
        {
            "comparison_modes": ["previous", "year_over_year"],
            "comparison_dates": [date(2026, 1, day) for day in range(1, 30)],
        },
    ):
        with pytest.raises(ValueError):
            SalesReportQuery(anchor_date=date(2026, 11, 23), **selection)
    dates = [date(2026, 11, 23) - timedelta(days=n) for n in range(1, 31)]
    query = SalesReportQuery(
        cycle="custom",
        anchor_date=date(2026, 11, 23),
        from_date=date(2026, 11, 23),
        to_date=date(2026, 11, 23),
        comparison_modes=[],
        comparison_dates=dates,
        trend_periods=1,
    )
    windows, current, _, _, _ = report_windows(query, date(2026, 12, 3))
    assert len(windows) == 31
    assert (
        len(
            comparison_windows(
                query, next(p for p in windows if p.period_id == current)
            )
        )
        == 30
    )
    with pytest.raises(ValueError):
        SalesReportQuery(
            **(query.model_dump() | {"comparison_dates": [*dates, date(2026, 1, 1)]})
        )
    mixed = SalesReportQuery(
        anchor_date=date(2026, 11, 23),
        comparison_modes=["previous", "year_over_year"],
        comparison_dates=dates[:28],
    )
    assert len(mixed.comparison_dates or []) == 28
    query = SalesReportQuery(
        cycle="year",
        anchor_date=date(2026, 1, 1),
        comparison_modes=["previous", "year_over_year"],
    )
    windows, current, _, _, _ = report_windows(query, date(2026, 12, 3))
    assert (
        len(
            comparison_windows(
                query, next(p for p in windows if p.period_id == current)
            )
        )
        == 1
    )


@pytest.mark.parametrize(
    "cycle,anchor,cutoff,days",
    [
        ("week", date(2026, 12, 2), date(2026, 12, 2), 3),
        ("month", date(2026, 12, 2), date(2026, 12, 2), 2),
        ("quarter", date(2026, 11, 15), date(2026, 11, 15), 46),
        ("year", date(2026, 3, 31), date(2026, 3, 31), 90),
    ],
)
def test_same_elapsed_trend_windows_are_server_aligned(
    cycle: ReportCycle, anchor: date, cutoff: date, days: int
) -> None:
    query = SalesReportQuery(
        cycle=cycle,
        anchor_date=anchor,
        as_of=cutoff,
        trend_basis="same_elapsed",
        trend_periods=6,
    )
    windows, _, _, trend, _ = report_windows(query, date(2026, 12, 3))
    by_id = {w.period_id: w for w in windows}
    assert all(
        (by_id[key].to_date - by_id[key].from_date).days + 1
        == min(days, (by_id[key].calendar_to_date - by_id[key].from_date).days + 1)
        for key in trend
    )
    legacy = query.model_copy(update={"trend_basis": "calendar"})
    old_windows, _, _, old_trend, _ = report_windows(legacy, date(2026, 12, 3))
    assert all(
        w.is_full_calendar_period for w in old_windows if w.period_id in old_trend[:-1]
    )


def test_brief_query_sections_are_bounded_and_old_default_is_report() -> None:
    from app.analytics.report_models import SalesReportBriefQuery

    assert SalesReportQuery(anchor_date=date(2026, 12, 2)).view == "report"
    assert SalesReportBriefQuery(anchor_date=date(2026, 12, 2)).sections == ["summary"]
    with pytest.raises(ValueError):
        SalesReportBriefQuery(
            anchor_date=date(2026, 12, 2), sections=["summary", "summary"]
        )


def sample_report(query: SalesReportQuery | None = None) -> SalesReportResponse:
    from datetime import UTC, datetime

    from app.analytics.report_models import SalesReportResponse

    query = query or SalesReportQuery(
        anchor_date=date(2026, 11, 28), as_of=date(2026, 11, 29)
    )
    facts = report_facts(synthetic_analysis().summary)

    def rank(metric: str, direction: str) -> dict[str, Any]:
        return {
            "metric": metric,
            "direction": direction,
            "entries": [],
            "total_eligible": 0,
            "excluded_count": 0,
            "has_more": False,
            "cutoff_tie_count": 0,
        }

    return SalesReportResponse.model_validate(
        {
            "site_id": "1",
            "site_code": "synthetic",
            "report_source_scope_id": "1",
            "reporting_timezone": "America/Los_Angeles",
            "as_of": query.as_of or date(2026, 11, 29),
            "snapshot": "a" * 64,
            "source_reference": "b" * 64,
            "query": query,
            "current_period_id": "2026-11-23:2026-11-29",
            "baseline_period_id": None,
            "trend_period_ids": ["2026-11-23:2026-11-29"],
            "periods": [
                {
                    "window": {
                        "period_id": "2026-11-23:2026-11-29",
                        "label": "2026-W48",
                        "from_date": date(2026, 11, 23),
                        "to_date": date(2026, 11, 29),
                        "calendar_to_date": date(2026, 11, 29),
                        "is_open": False,
                        "is_full_calendar_period": True,
                    },
                    "facts": facts,
                    "coverage": {
                        kind: {
                            "published_days": 1,
                            "expected_days": 7,
                            "missing_dates": [],
                        }
                        for kind in ["business_report", "return_report"]
                    },
                }
            ],
            "comparison": None,
            "entities": [],
            "rankings": {
                "highest_units": rank("units", "desc"),
                "lowest_units": rank("units", "asc"),
                "highest_returns": rank("returns", "desc"),
            },
            "selected_entity_count": 0,
            "site_quality": {"scope": "site", "unmatched_business_rows": 0},
            "platform_identity_review": None,
            "provenance": {
                "catalog_version_id": "1",
                "catalog_version": 1,
                "return_dedup_snapshot_id": "1",
                "site_config_version_id": "1",
                "publication_members_digest": "sha256:" + "c" * 64,
                "publication_member_count": 14,
                "published_member_count": 2,
                "consistent_as_of": datetime(2026, 12, 2, tzinfo=UTC),
                "latest_business_report_date": date(2026, 11, 28),
                "latest_return_report_date": date(2026, 11, 28),
            },
            "warnings": ["Synthetic fixture; missing reports are not zero."],
        }
    )


def test_brief_sections_keep_quality_source_and_reason_conservation() -> None:
    from app.analytics.report_models import SalesReportBriefResponse
    from app.analytics.report_projection import brief_report
    from pydantic import ValidationError

    full = sample_report()
    brief = brief_report(full)
    assert len(brief.periods) == 1
    assert brief.periods[0].values == full.periods[0].facts.values
    assert brief.periods[0].quality == full.periods[0].facts.quality
    assert brief.entity_scope == "none" and brief.returned_entity_count == 0
    assert not brief.reasons and not brief.entities and not brief.rankings
    assert len(brief.model_dump_json()) < len(full.model_dump_json())
    full.query.sections = ["summary", "trend", "reasons"]
    brief = brief_report(full)
    assert (
        sum(r.quantity for r in brief.reasons[brief.current_period_id])
        == brief.periods[0].values.returns
    )
    broken = brief.model_dump()
    broken["trend_period_ids"] = ["missing"]
    with pytest.raises(ValidationError):
        SalesReportBriefResponse.model_validate(broken)


def test_brief_rankings_include_current_entity_quantities() -> None:
    from app.analytics.report_models import RankingEntry, ReportEntity
    from app.analytics.report_projection import brief_report

    full = sample_report()
    full.query.sections = ["summary", "rankings"]
    full.selected_entity_count = 1
    facts = full.periods[0].facts
    full.entities = [
        ReportEntity(
            entity_id="style:1",
            style_id="1",
            sku_id=None,
            style_code="DEMO",
            label="Synthetic",
            standard_color=None,
            standard_size=None,
            status="enabled",
            selected_sku_count=1,
            mapped_sku_count=1,
            periods={full.current_period_id: facts},
            comparison=None,
        )
    ]
    full.rankings["highest_units"].entries = [RankingEntry(entity_id="style:1", rank=1)]
    full.rankings["highest_units"].total_eligible = 1
    brief = brief_report(full)
    assert brief.entities[0].periods[brief.current_period_id].values == facts.values
    assert brief.entity_scope == "ranking_members"
    assert brief.selected_entity_count == brief.returned_entity_count == 1


def test_custom_windows_cover_exact_dates_equal_length_trends_and_baselines() -> None:
    query = SalesReportQuery(
        cycle="custom",
        anchor_date=date(2026, 11, 1),
        from_date=date(2026, 11, 23),
        to_date=date(2026, 11, 28),
        as_of=date(2026, 11, 28),
        comparison_modes=["previous", "year_over_year"],
        comparison_dates=[date(2026, 10, 1)],
        trend_periods=3,
    )
    windows, current, baseline, trend, alignment = report_windows(
        query, date(2026, 12, 4)
    )
    assert query.anchor_date == date(2026, 11, 28)
    assert current == "2026-11-23:2026-11-28"
    assert baseline == "2026-11-17:2026-11-22"
    assert alignment == "custom_equal_days"
    assert trend == ["2026-11-11:2026-11-16", "2026-11-17:2026-11-22", current]
    by_id = {window.period_id: window for window in windows}
    assert len(windows) == len(by_id)
    assert "2025-11-23:2025-11-28" in by_id
    assert "2026-10-01:2026-10-06" in by_id
    assert all((window.to_date - window.from_date).days == 5 for window in windows)
    assert len(comparison_windows(query, by_id[current])) == 3


def test_custom_leap_year_comparison_reports_unequal_days() -> None:
    query = SalesReportQuery(
        cycle="custom",
        anchor_date=date(2024, 3, 1),
        from_date=date(2024, 2, 28),
        to_date=date(2024, 3, 1),
        as_of=date(2024, 3, 1),
        comparison="year_over_year",
    )
    windows, current, baseline, _, alignment = report_windows(query, date(2024, 3, 2))
    assert baseline == "2023-02-28:2023-03-01"
    by_id = {window.period_id: window for window in windows}
    facts = report_facts(synthetic_analysis().summary)
    comparison = compare_periods(
        by_id[current], by_id[baseline], {current: facts, baseline: facts}, alignment
    )
    assert not comparison.equal_days and not comparison.units.comparable
    assert "elapsed_window_shortened_by_calendar" in comparison.units.limitations


@pytest.mark.parametrize(
    "bounds",
    [
        {},
        {"from_date": date(2026, 1, 2), "to_date": date(2026, 1, 1)},
        {"from_date": date(2025, 1, 1), "to_date": date(2026, 1, 2)},
    ],
)
def test_custom_bounds_require_one_to_366_days(bounds: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        SalesReportQuery(cycle="custom", anchor_date=date(2026, 1, 1), **bounds)


def test_custom_cutoff_overlap_and_calendar_fields_are_rejected() -> None:
    with pytest.raises(ValueError):
        SalesReportQuery(
            cycle="week",
            anchor_date=date(2026, 1, 1),
            from_date=date(2026, 1, 1),
            to_date=date(2026, 1, 2),
        )
    query = SalesReportQuery(
        cycle="custom",
        anchor_date=date(2026, 1, 3),
        from_date=date(2026, 1, 1),
        to_date=date(2026, 1, 3),
        as_of=date(2026, 1, 2),
    )
    with pytest.raises(ValueError):
        report_windows(query, date(2026, 1, 4))
    query.as_of = date(2026, 1, 3)
    query.comparison_dates = [date(2025, 12, 31)]
    with pytest.raises(ValueError):
        report_windows(query, date(2026, 1, 4))


def test_custom_bounds_do_not_change_legacy_query_serialization() -> None:
    query = SalesReportQuery(anchor_date=date(2026, 11, 28))
    assert "from_date" not in query.model_dump(mode="json")
    assert "to_date" not in query.model_dump(mode="json")
    assert "include_reason_rankings" not in query.model_dump(mode="json")
    custom = SalesReportQuery(
        cycle="custom",
        anchor_date=date(2026, 11, 28),
        from_date=date(2026, 11, 23),
        to_date=date(2026, 11, 28),
    )
    assert custom.model_dump(mode="json")["from_date"] == "2026-11-23"
    assert custom.model_dump(mode="json")["to_date"] == "2026-11-28"


@pytest.mark.parametrize(
    "cycle,grain,anchor,cutoff",
    [
        ("week", "day", "2026-12-31", "2027-01-03"),
        ("month", "day", "2024-02-15", "2024-03-01"),
        ("quarter", "month", "2026-12-01", "2026-12-02"),
        ("year", "quarter", "2026-12-01", "2026-12-02"),
        ("year", "week", "2026-12-01", "2026-12-02"),
    ],
)
def test_breakdown_partitions_current_actual_bounds(
    cycle: Any, grain: Any, anchor: str, cutoff: str
) -> None:
    from app.analytics.report_service import breakdown_windows

    query = SalesReportQuery(
        cycle=cycle,
        anchor_date=date.fromisoformat(anchor),
        as_of=date.fromisoformat(cutoff),
        breakdown=grain,
    )
    windows, current_id, _, _, _ = report_windows(query, date(2027, 1, 4))
    current = next(window for window in windows if window.period_id == current_id)
    parts = breakdown_windows(query, current)
    assert parts[0].from_date == current.from_date
    assert parts[-1].to_date == current.to_date
    assert all(a.to_date + timedelta(days=1) == b.from_date for a, b in pairwise(parts))
    assert (
        sum((w.to_date - w.from_date).days + 1 for w in parts)
        == (current.to_date - current.from_date).days + 1
    )
    if grain == "day":
        assert all(w.from_date == w.to_date for w in parts)
    assert "breakdown" not in SalesReportQuery(anchor_date=date(2026, 1, 1)).model_dump(
        mode="json"
    )


def test_custom_breakdown_clips_both_month_boundaries() -> None:
    from app.analytics.report_service import breakdown_windows

    query = SalesReportQuery(
        cycle="custom",
        anchor_date=date(2026, 3, 4),
        from_date=date(2026, 1, 15),
        to_date=date(2026, 3, 4),
        breakdown="month",
    )
    windows, current_id, _, _, _ = report_windows(query, date(2026, 12, 4))
    parts = breakdown_windows(
        query, next(w for w in windows if w.period_id == current_id)
    )
    assert [(w.from_date, w.to_date, w.is_full_calendar_period) for w in parts] == [
        (date(2026, 1, 15), date(2026, 1, 31), False),
        (date(2026, 2, 1), date(2026, 2, 28), True),
        (date(2026, 3, 1), date(2026, 3, 4), False),
    ]


def test_brief_breakdown_is_opt_in_under_trend_section() -> None:
    from app.analytics.report_projection import brief_report

    report = sample_report()
    report.breakdown_period_ids = [report.current_period_id]
    report.query.sections = ["summary"]
    brief = brief_report(report)
    assert "breakdown_period_ids" not in brief.model_dump(mode="json")
    report.query.sections = ["summary", "trend"]
    brief = brief_report(report)
    assert brief.breakdown_period_ids == [report.current_period_id]
    assert len({p.window.period_id for p in brief.periods}) == len(brief.periods)


@pytest.mark.parametrize(
    ("units", "returns", "expected", "reason"),
    [
        (10, 2, "0.200000", None),
        (3, 2, "0.666667", None),
        (2, 3, "1.500000", None),
        (2, 0, "0.000000", None),
        (0, 2, None, "zero_sales"),
        (None, 2, None, "quantity_missing"),
        (2, None, None, "quantity_missing"),
    ],
)
def test_observed_return_sales_ratio_preserves_zero_missing_and_above_one(
    units: int | None, returns: int | None, expected: str | None, reason: str | None
) -> None:
    from app.analytics.report_service import return_sales_ratio

    facts = report_facts(synthetic_analysis().summary)
    facts.values.units, facts.values.returns = units, returns
    ratio = return_sales_ratio(facts)
    assert ratio.value == expected
    assert ratio.null_reason == reason
    assert ratio.units == units and ratio.returns == returns


def test_ratio_projection_is_opt_in_and_keeps_quality() -> None:
    from app.analytics.report_service import return_sales_ratio

    query = SalesReportQuery(anchor_date=date(2026, 11, 28))
    assert "include_return_sales_ratio" not in query.model_dump(mode="json")
    assert "return_sales_ratio" not in sample_report().model_dump(mode="json")
    facts = report_facts(synthetic_analysis().summary)
    facts.quality.returns.is_partial = True
    assert return_sales_ratio(facts).is_partial
    facts.quality.returns.is_partial = False
    facts.quality.returns.source_completeness = "indeterminate"
    assert return_sales_ratio(facts).is_partial
