# ruff: noqa: RUF001 -- Chinese metric explanations.
"""Definitions and aggregation without inference from external SKU names."""

import hashlib
import json
from collections import defaultdict
from collections.abc import Mapping, Sequence
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from app.analytics.analysis_models import (
    AnalysisDimension,
    AnalysisGroup,
    AnalysisPeriod,
    AnalysisVariant,
    Grain,
    QuantityMetrics,
    ReturnReason,
)
from app.analytics.analysis_sql import ADDITIVE_FIELDS
from app.analytics.style_models import MetricValue, PublicationDay
from app.analytics.style_service import (
    CoverageFacts,
    MetricAggregate,
    build_metric_values,
    ratio_text,
)
from app.parsers.rules import REPORT_RULES

# Display translations only. Unknown platform codes remain distinct and visible.
REASON_LABELS = {
    "APPAREL_TOO_SMALL": "尺码偏小",
    "APPAREL_TOO_LARGE": "尺码偏大",
    "APPAREL_COLOR": "颜色与预期不符",
    "APPAREL_STYLE": "款式与预期不符",
    "UNWANTED_ITEM": "不再需要",
    "DEFECTIVE": "商品有缺陷",
    "NOT_AS_DESCRIBED": "与描述不符",
    "NO_REASON_GIVEN": "未说明原因",
    "UNDELIVERABLE_UNKNOWN": "无法投递（原因不明）",
    "QUALITY_UNACCEPTABLE": "质量未达预期",
    "DID_NOT_LIKE_FABRIC": "不喜欢面料",
    "FOUND_BETTER_PRICE": "找到更优惠的价格",
    "MISSED_ESTIMATED_DELIVERY": "未在预计时间送达",
    "DAMAGED_BY_FC": "商品在配送中心损坏",
    "ORDERED_WRONG_ITEM": "订错商品",
    "SWITCHEROO": "商品调换（具体情况待核）",
    "DID_NOT_LIKE_COLOR": "不喜欢颜色",
    "NEVER_ARRIVED": "未收到商品",
    "DAMAGED_BY_CARRIER": "商品在承运途中损坏",
    "EXTRA_ITEM": "多余商品",
}


def field_directory() -> dict[str, Any]:
    """Source fields are discoverable; sensitive values are never granted here."""
    sensitive = {"order_id", "license_plate_number", "customer_comments"}
    excluded = {"ordered_product_sales", "ordered_product_sales_b2b"}
    fields = []
    for report_type, rule in REPORT_RULES.items():
        for field in rule.fields:
            key = field.target_name
            kind = field.kind.value
            percentage = "percentage" in str(kind).lower()
            fields.append(
                {
                    "report_type": report_type,
                    "key": key,
                    "source_header": field.source_name,
                    "source_type": kind,
                    "unit": "ratio"
                    if percentage
                    else ("USD" if kind == "usd" else None),
                    "access": "restricted_not_exposed"
                    if key in sensitive
                    else (
                        "excluded_from_quantity_analysis"
                        if key in excluded
                        else "readable"
                    ),
                    "read_path": None
                    if key in sensitive | excluded
                    else "source_fields",
                    "aggregation": "source_value_only"
                    if percentage
                    else (
                        "sum_quantity_by_reason"
                        if key == "reason"
                        else "see_metric_definitions"
                    ),
                }
            )
    return {
        "schema_version": "clsen-sales-fields-v1",
        "facts_included": False,
        "coverage": "supported_report_schema",
        "fields": fields,
        "metric_definitions": {
            "units": "已订购商品数量之和，单位件，不是订单数",
            "returns": "有效去重退货quantity之和，按明确return_basis，不等于已回库",
            "sessions": "源报表会话数之和；跨SKU合计不代表去重访客",
            "conversion": "SUM(units_ordered)/SUM(sessions_total)，"
            "比例可超过1，分母非正为null",
            "additional_metrics": "B2B是总量中的子集；total_order_items不是独立订单数；"
            "按需提供，不与总量重复相加",
            "source_percentages": "源百分数除100转换为比例，12.5%返回0.125，可超过1；"
            "仅源日级读取，不跨日/SKU直接求和或平均",
            "return_reasons": "每个原始代码一项，空值单列，SUM(quantity)；"
            "中文标签为显示翻译，不自动合并原因",
        },
        "reason_label_version": "display-zh-v3",
        "reason_labels": REASON_LABELS,
        "limitations": [
            "无销售订单批次最终退货率",
            "无利润/广告回报",
            "库存MCP未接入",
            "跨系统商品对应需明确确认",
        ],
    }


def snapshot_digest(parts: Mapping[str, Any]) -> str:
    return hashlib.sha256(
        json.dumps(
            parts,
            sort_keys=True,
            ensure_ascii=False,
            default=str,
            separators=(",", ":"),
        ).encode()
    ).hexdigest()


def period_start(day: date, grain: Grain) -> date:
    if grain == "week":
        return day - timedelta(days=day.weekday())
    if grain == "year":
        return day.replace(month=1, day=1)
    if grain == "quarter":
        return day.replace(month=((day.month - 1) // 3) * 3 + 1, day=1)
    return day.replace(day=1) if grain == "month" else day


def aggregate_totals(
    from_date: date,
    to_date: date,
    business_rows: Sequence[Mapping[str, Any]],
    return_rows: Sequence[Mapping[str, Any]],
    members: Sequence[PublicationDay],
    return_basis: Any,
    unresolved_return_rows: int,
) -> AnalysisPeriod:
    business = business_rows
    returns = return_rows

    def coverage(report_type: str) -> CoverageFacts:
        observed = {
            m.report_date
            for m in members
            if m.report_type == report_type
            and m.report_status == "published"
            and from_date <= m.report_date <= to_date
        }
        return CoverageFacts((to_date - from_date).days + 1, len(observed))

    bc, rc = coverage("business_report"), coverage("return_report")

    def total(key: str, rows: Sequence[Mapping[str, Any]]) -> Any:
        return sum((r[key] or 0 for r in rows), 0)

    aggregate = MetricAggregate(
        units=int(total("units", business)),
        sales=Decimal(0),
        sessions=int(total("sessions", business)),
        returns=int(total("returns", returns)),
        business_fact_rows=int(total("business_fact_rows", business)),
        return_fact_rows=int(total("return_fact_rows", returns)),
    )
    extra: dict[str, MetricValue] = {}
    for key in ADDITIVE_FIELDS:
        value = total(key, business)
        other = MetricAggregate(
            units=int(value),
            business_fact_rows=aggregate.business_fact_rows,
        )
        values = build_metric_values(
            other,
            business_coverage=bc,
            return_coverage=rc,
            return_basis=return_basis,
            unresolved_return_rows=0,
        )
        extra[key] = values.units
    return AnalysisPeriod(
        from_date=from_date,
        to_date=to_date,
        metrics=quantity_metrics(
            build_metric_values(
                aggregate,
                business_coverage=bc,
                return_coverage=rc,
                return_basis=return_basis,
                unresolved_return_rows=unresolved_return_rows,
            )
        ),
        additional_metrics=extra,
        return_reasons=group_reasons(returns),
    )


def aggregate_period(
    from_date: date,
    to_date: date,
    business_rows: Sequence[Mapping[str, Any]],
    return_rows: Sequence[Mapping[str, Any]],
    members: Sequence[PublicationDay],
    return_basis: Any,
    unresolved_return_rows: int,
    *,
    identity_complete: bool = True,
) -> AnalysisPeriod:
    period = aggregate_totals(
        from_date,
        to_date,
        [r for r in business_rows if from_date <= r["metric_date"] <= to_date],
        [r for r in return_rows if from_date <= r["metric_date"] <= to_date],
        members,
        return_basis,
        unresolved_return_rows,
    )
    if not identity_complete:
        period.metrics.units.is_partial = True
        period.metrics.returns.is_partial = True
    return period


def quantity_metrics(values: Any) -> QuantityMetrics:
    return QuantityMetrics(
        **{
            key: getattr(values, key)
            for key in ("units", "returns", "sessions", "conversion")
        }
    )


def period_groups(
    period: AnalysisPeriod,
    dimension: AnalysisDimension,
    variants: Sequence[AnalysisVariant],
    business_rows: Sequence[Mapping[str, Any]],
    return_rows: Sequence[Mapping[str, Any]],
    members: Sequence[PublicationDay],
    return_basis: Any,
    unresolved: Mapping[int, int],
) -> list[AnalysisGroup]:
    if dimension == "total":
        return []
    buckets: dict[str, list[AnalysisVariant]] = defaultdict(list)
    for variant in variants:
        key = (
            variant.sku_id
            if dimension == "sku"
            else getattr(variant, f"standard_{dimension}")
        )
        buckets[key].append(variant)
    result = []
    for key, items in sorted(buckets.items()):
        ids = {item.sku_id for item in items}
        pending = sum(unresolved.get(int(sku), 0) for sku in ids)
        aggregate = aggregate_period(
            period.from_date,
            period.to_date,
            [r for r in business_rows if str(r["sku_id"]) in ids],
            [r for r in return_rows if str(r["sku_id"]) in ids],
            members,
            return_basis,
            pending,
            identity_complete=all(item.seller_sku_aliases for item in items),
        )
        label = (
            f"{items[0].standard_color} · {items[0].standard_size}"
            if dimension == "sku"
            else key
        )
        result.append(
            AnalysisGroup(
                key=key,
                label=label,
                sku_ids=sorted(ids),
                metrics=aggregate.metrics,
                additional_metrics=aggregate.additional_metrics,
                return_reasons=aggregate.return_reasons,
                unresolved_return_rows=pending,
            )
        )
    return result


def group_reasons(rows: Sequence[Mapping[str, Any]]) -> list[ReturnReason]:
    quantities: dict[str | None, int] = defaultdict(int)
    for row in rows:
        code = row["reason"]
        code = code if isinstance(code, str) and code.strip() else None
        quantities[code] += int(row["returns"])
    total = sum(quantities.values())
    return [
        ReturnReason(
            code=code,
            label="未说明原因" if code is None else REASON_LABELS.get(code, code),
            label_status="missing"
            if code is None
            else ("mapped" if code in REASON_LABELS else "unknown_code"),
            quantity=quantity,
            share_of_observed_returns=ratio_text(quantity, total),
        )
        for code, quantity in sorted(
            quantities.items(), key=lambda item: (-item[1], item[0] or "")
        )
    ]
