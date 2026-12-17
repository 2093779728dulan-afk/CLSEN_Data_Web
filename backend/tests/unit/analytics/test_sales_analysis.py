import json
from datetime import date
from decimal import Decimal

import pytest
from app.analytics.analysis_models import AnalysisDimension, Grain
from app.analytics.analysis_service import (
    aggregate_period,
    field_directory,
    group_reasons,
    period_start,
    snapshot_digest,
)
from app.analytics.analysis_sql import ADDITIVE_FIELDS
from app.analytics.style_models import PublicationDay
from app.imports.types import ReportType


def member(day: date, report_type: ReportType = "business_report") -> PublicationDay:
    return PublicationDay(
        report_type=report_type,
        report_date=day,
        report_status="published",
        dataset_id="1",
        published_version_id="2",
        snapshot_member_id=None,
        pointer_revision=1,
    )


def test_reasons_sum_quantity_keep_unknown_and_missing_separate() -> None:
    values = group_reasons(
        [
            {"reason": "APPAREL_TOO_SMALL", "returns": 2},
            {"reason": "APPAREL_TOO_SMALL", "returns": 3},
            {"reason": "APPAREL_COLOR", "returns": 7},
            {"reason": None, "returns": 2},
            {"reason": "NEW_PLATFORM_CODE", "returns": 4},
        ]
    )
    assert sum(v.quantity for v in values) == 18
    assert next(v.quantity for v in values if v.code == "APPAREL_TOO_SMALL") == 5
    unknown = next(v for v in values if v.code == "NEW_PLATFORM_CODE")
    assert (unknown.label, unknown.label_status) == (
        "NEW_PLATFORM_CODE",
        "unknown_code",
    )
    assert next(v for v in values if v.code is None).quantity == 2


def test_period_conversion_is_ratio_of_sums_and_missing_days_stay_partial() -> None:
    start, end = date(2026, 11, 23), date(2026, 11, 25)
    rows = [
        dict.fromkeys(ADDITIVE_FIELDS, 0)
        | {
            "metric_date": day,
            "units": units,
            "sessions": sessions,
            "sales": Decimal("10.00"),
            "business_fact_rows": 1,
        }
        for day, units, sessions in [(start, 1, 2), (end, 1, 8)]
    ]
    result = aggregate_period(
        start, end, rows, [], [member(start), member(end)], "report_date", 0
    )
    assert result.metrics.conversion.value == "0.200000"
    assert result.metrics.units.value == 2
    assert result.metrics.units.is_partial
    assert result.metrics.units.observed_days == 2
    assert result.metrics.returns.value is None


@pytest.mark.parametrize("mapped_count", [0, 1, 2])
def test_selected_identity_quality_survives_summary_trend_and_group_projection(
    mapped_count: int,
) -> None:
    from app.analytics.analysis_projection import compact_analysis
    from app.analytics.analysis_service import period_groups
    from tests.unit.analytics.sales_analysis_samples import DAY, synthetic_analysis

    sample = synthetic_analysis()
    variants = [
        sample.variants[0].model_copy(
            update={
                "sku_id": str(11 + index),
                "standard_color": "Navy" if index == 0 else "White",
                "seller_sku_aliases": (
                    sample.variants[0].seller_sku_aliases
                    if index < mapped_count
                    else []
                ),
            }
        )
        for index in range(2)
    ]
    business = (
        [
            dict.fromkeys(ADDITIVE_FIELDS, 0)
            | {
                "sku_id": 11,
                "metric_date": DAY,
                "units": 20,
                "sessions": 100,
                "business_fact_rows": 1,
            }
        ]
        if mapped_count
        else []
    )
    returns = (
        [
            {
                "sku_id": 11,
                "metric_date": DAY,
                "reason": "APPAREL_TOO_SMALL",
                "returns": 14,
                "return_fact_rows": 1,
            }
        ]
        if mapped_count
        else []
    )
    period = aggregate_period(
        DAY,
        DAY,
        business,
        returns,
        sample.source_report_coverage.days,
        "event_date",
        0,
        identity_complete=mapped_count == 2,
    )
    expected_values = {
        "units": 20 if mapped_count else 0,
        "returns": 14 if mapped_count else 0,
    }
    sample = sample.model_copy(
        update={"variants": variants, "summary": period, "periods": [period]}
    )
    for view in ("summary", "trend"):
        result = compact_analysis(
            sample.model_dump(mode="json"), source_fields=False, result_view=view
        )
        facts = result["summary"] if view == "summary" else result["periods"][0]
        assert facts["values"] == expected_values
        assert facts["quality"]["units"]["is_partial"] is (mapped_count < 2)
        assert facts["quality"]["returns"]["is_partial"] is (mapped_count < 2)
        assert facts["quality"]["units"]["source_completeness"] == "complete"
        assert facts["quality"]["returns"]["source_completeness"] == "indeterminate"
        assert result["coverage"]["business_report"]["published_days"] == 1
        assert len(result["unmapped_sku_ids"]) == 2 - mapped_count

    for dimension in ("color", "size", "sku"):
        period.groups = period_groups(
            period,
            dimension,
            variants,
            business,
            returns,
            sample.source_report_coverage.days,
            "event_date",
            {},
        )
        result = compact_analysis(
            sample.model_dump(mode="json"), source_fields=False, result_view="breakdown"
        )
        groups = result["periods"][0]["groups"]
        for group in groups:
            group_variants = [v for v in variants if v.sku_id in group["sku_ids"]]
            partial = any(not v.seller_sku_aliases for v in group_variants)
            assert group["quality"]["units"]["is_partial"] is partial
            assert group["quality"]["returns"]["is_partial"] is partial
        assert (
            sum(group["values"]["units"] for group in groups)
            == expected_values["units"]
        )
        assert (
            sum(group["values"]["returns"] for group in groups)
            == expected_values["returns"]
        )


@pytest.mark.parametrize(
    ("day", "grain", "expected"),
    [
        (date(2027, 1, 1), "week", date(2026, 12, 28)),
        (date(2026, 12, 31), "month", date(2026, 12, 1)),
    ],
)
def test_bucket_boundary(day: date, grain: Grain, expected: date) -> None:
    assert period_start(day, grain) == expected


def test_field_directory_marks_source_ratios_and_sensitive_fields() -> None:
    result = field_directory()
    assert result["facts_included"] is False
    fields = {f["key"]: f for f in result["fields"]}
    assert len(result["fields"]) == 35
    assert fields["featured_offer_percentage"]["aggregation"] == "source_value_only"
    assert fields["customer_comments"]["access"] == "restricted_not_exposed"
    assert fields["customer_comments"]["read_path"] is None
    assert fields["reason"]["read_path"] == "source_fields"
    from app.analytics.analysis_models import ReportObservation
    from pydantic import ValidationError
    from tests.unit.analytics.sales_analysis_samples import synthetic_analysis

    for kind, key in (
        ("business_report", "ordered_product_sales"),
        ("return_report", "order_id"),
    ):
        with pytest.raises(ValidationError):
            ReportObservation.model_validate(
                {
                    "report_type": kind,
                    "report_date": date(2026, 11, 23),
                    "sku_id": "11",
                    "source_key_id": "1",
                    "version_id": "1",
                    "values": {key: "excluded"},
                }
            )
    sample = synthetic_analysis().model_dump(mode="json")
    sample["platform_identity_review"] = {
        "pending_metrics": {"units": 2, "sales": "999.00"}
    }
    from app.analytics.analysis_models import SalesAnalysisResponse

    validated = SalesAnalysisResponse.model_validate_json(json.dumps(sample))
    assert validated.platform_identity_review == {"pending_metrics": {"units": 2}}


def test_snapshot_binds_user_scope_versions_and_selection() -> None:
    base = {"user": 1, "site": 1, "version": 5, "sku": "7"}
    digest = snapshot_digest(base)
    for key in base:
        assert digest != snapshot_digest(base | {key: "changed"})


def test_weekly_dimension_projection_is_quantity_only_and_keeps_missing_days() -> None:
    from datetime import timedelta

    from app.analytics.analysis_projection import compact_analysis
    from app.analytics.analysis_service import period_groups
    from app.analytics.analysis_sql import SOURCE_FIELDS
    from tests.unit.analytics.sales_analysis_samples import synthetic_analysis

    start = date(2026, 11, 23)
    end = start + timedelta(days=6)
    sample = synthetic_analysis()
    variants = [
        sample.variants[0].model_copy(
            update={
                "sku_id": str(index + 1),
                "standard_color": "Navy" if index < 20 else "White",
                "standard_size": "M" if index % 2 else "S",
            }
        )
        for index in range(37)
    ]
    kinds: tuple[ReportType, ...] = ("business_report", "return_report")
    members = [
        member(start + timedelta(days=day), kind) for day in range(6) for kind in kinds
    ]
    members += [
        PublicationDay(
            report_type=kind,
            report_date=end,
            report_status="missing",
            dataset_id=None,
            published_version_id=None,
            snapshot_member_id=None,
            pointer_revision=None,
        )
        for kind in kinds
    ]
    business = [
        dict.fromkeys(ADDITIVE_FIELDS, 0)
        | {
            "sku_id": int(v.sku_id),
            "metric_date": start + timedelta(days=day),
            "units": 1,
            "sessions": 2,
            "sales": Decimal("999.99"),
            "business_fact_rows": 1,
        }
        for v in variants
        for day in range(6)
    ]
    returns = [
        {
            "sku_id": 1,
            "metric_date": start,
            "reason": "APPAREL_TOO_SMALL",
            "returns": quantity,
            "return_fact_rows": 1,
        }
        for quantity in (2, 3)
    ]
    period = aggregate_period(start, end, business, returns, members, "event_date", 1)
    assert period.metrics.units.value == 222
    assert period.metrics.units.observed_days == 6
    assert period.metrics.units.is_partial
    assert period.metrics.returns.source_completeness == "indeterminate"
    dimensions: tuple[tuple[AnalysisDimension, int], ...] = (
        ("color", 2),
        ("size", 2),
        ("sku", 37),
    )
    for dimension, count in dimensions:
        groups = period_groups(
            period,
            dimension,
            variants,
            business,
            returns,
            members,
            "event_date",
            {1: 1},
        )
        assert len(groups) == count
        assert sum(int(group.metrics.units.value or 0) for group in groups) == 222
        assert sum(int(group.metrics.returns.value or 0) for group in groups) == 5
        period.groups = groups
        sample = sample.model_copy(
            update={
                "dimension": dimension,
                "grain": "week",
                "variants": variants,
                "summary": period,
                "periods": [period],
                "return_reasons": period.return_reasons,
                "reason_quantity_total": 5,
                "unresolved_return_rows": 1,
                "source_report_coverage": sample.source_report_coverage.model_copy(
                    update={
                        "coverage_from": start,
                        "coverage_to": end,
                        "days": members,
                    }
                ),
            }
        )
        body = sample.model_dump(mode="json", by_alias=True)
        result = compact_analysis(body, source_fields=False, result_view="breakdown")
        assert len(result["periods"]) == 1
        assert len(result["periods"][0]["groups"]) == count
        assert "summary" not in result and "variants" not in result
        assert result["coverage"]["business_report"]["missing_dates"] == [
            end.isoformat()
        ]
        assert result["periods"][0]["groups"][0]["values"].keys() == {
            "units",
            "returns",
        }
    summary = compact_analysis(body, source_fields=False)
    assert summary["summary"]["values"] == {"units": 222, "returns": 5}
    assert len(summary["summary"]["return_reasons"]) == 1
    assert "periods" not in summary and "sku_identities" not in summary
    assert "sales" not in period.metrics.model_dump()
    assert not {"ordered_product_sales", "ordered_product_sales_b2b"}.intersection(
        SOURCE_FIELDS
    )
    fields = {f["key"]: f for f in field_directory()["fields"]}
    assert (
        fields["ordered_product_sales"]["access"] == "excluded_from_quantity_analysis"
    )
    assert fields["unit_session_percentage"]["unit"] == "ratio"
