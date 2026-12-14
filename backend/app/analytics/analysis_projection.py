"""One quantity-only result contract for the reconciliation page and MCP."""

from typing import Any

from app.analytics.analysis_models import ResultView


def _facts(value: dict[str, Any], auxiliary: bool) -> dict[str, Any]:
    metrics = {key: value["metrics"][key] for key in ("units", "returns")}
    if auxiliary:
        metrics |= {key: value["metrics"][key] for key in ("sessions", "conversion")}
        metrics |= value["additional_metrics"]
    return {
        "values": {key: metric["value"] for key, metric in metrics.items()},
        "quality": {
            key: {name: field for name, field in metric.items() if name != "value"}
            for key, metric in metrics.items()
        },
        "return_reasons": value["return_reasons"],
    }


def _identity(variant: dict[str, Any]) -> dict[str, Any]:
    aliases = variant["seller_sku_aliases"]
    return {
        **{
            key: variant[key]
            for key in (
                "sku_id",
                "standard_color",
                "standard_size",
                "status",
                "internal_display_sku",
            )
        },
        "seller_sku_codes": sorted(
            {
                alias["preview"]
                for alias in aliases
                if not alias["is_unsafe"] and not alias["is_truncated"]
            }
        ),
        "unusable_alias_count": sum(
            alias["is_unsafe"] or alias["is_truncated"] for alias in aliases
        ),
        "mapping_state": "mapped" if aliases else "no_approved_source_alias",
    }


def compact_analysis(
    value: dict[str, Any],
    *,
    source_fields: bool,
    result_view: ResultView = "summary",
    include_auxiliary: bool = False,
) -> dict[str, Any]:
    shared = {
        key: value[key]
        for key in (
            "schema_version",
            "site_id",
            "site_code",
            "report_source_scope_id",
            "style",
            "selected_sku_id",
            "snapshot",
            "provenance",
            "platform_identity_review",
            "identity_link_status",
            "warnings",
        )
    }
    days = value["source_report_coverage"]["days"]
    shared |= {
        "representation": "quantity-v1",
        "selection": {
            "from_date": value["summary"]["from_date"],
            "to_date": value["summary"]["to_date"],
            "grain": value["grain"],
            "dimension": value["dimension"],
            "week_starts_on": value["week_starts_on"],
        },
        "coverage": {
            kind: {
                "expected_days": value["summary"]["metrics"][metric]["expected_days"],
                "published_days": value["summary"]["metrics"][metric]["observed_days"],
                "missing_dates": [
                    day["report_date"]
                    for day in days
                    if day["report_type"] == kind
                    and day["report_status"] == "missing"
                    and value["summary"]["from_date"]
                    <= day["report_date"]
                    <= value["summary"]["to_date"]
                ],
            }
            for kind, metric in (
                ("business_report", "units"),
                ("return_report", "returns"),
            )
        },
        "unresolved_return_rows": value["unresolved_return_rows"],
        "unmapped_sku_ids": [
            v["sku_id"] for v in value["variants"] if not v["seller_sku_aliases"]
        ],
    }
    if source_fields:
        return shared | {
            key: value[key]
            for key in ("observations", "page", "page_size", "has_more", "next_page")
        }
    shared["result_view"] = result_view
    if value["selected_sku_id"] is not None or result_view == "breakdown":
        shared["sku_identities"] = [_identity(v) for v in value["variants"]]
    if result_view == "summary":
        shared["summary"] = _facts(value["summary"], include_auxiliary)
    else:
        periods = []
        for period in value["periods"]:
            item = {key: period[key] for key in ("from_date", "to_date")}
            if result_view == "breakdown":
                item["groups"] = [
                    {
                        **{
                            key: group[key]
                            for key in (
                                "key",
                                "label",
                                "sku_ids",
                            )
                        },
                        **_facts(group, include_auxiliary),
                    }
                    for group in period["groups"]
                ]
            else:
                item |= _facts(period, include_auxiliary)
            periods.append(item)
        shared["periods"] = periods
    return shared
