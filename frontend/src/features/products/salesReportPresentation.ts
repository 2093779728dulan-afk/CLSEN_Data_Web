import type { components } from "../../api/generated";
import { conversionPercent } from "./ledgerInsights";
import type { ReportQuery, SalesReport } from "./salesReportsApi";

export type QuantityMetric = "units" | "returns";
export const MAX_COMPARISON_PERIODS = 30;
export const quantity = (value: number | null | undefined) => value == null ? "未知" : `${value.toLocaleString("zh-CN")} 件`;
export const quantityDifference = (value: number | null | undefined) => value == null ? "—" : value === 0 ? "=0 件" : `${value > 0 ? "+" : "−"}${Math.abs(value).toLocaleString("zh-CN")} 件`;
export const cycles = { week: "周报", month: "月报", quarter: "季报", year: "年报", custom: "自选" } as const;

export function shiftPeriod(anchor: string, cycle: ReportQuery["cycle"], direction: number, customDays = 1) {
  const date = new Date(`${anchor}T00:00:00Z`);
  if (Number.isNaN(date.valueOf())) return anchor;
  if (cycle === "custom") date.setUTCDate(date.getUTCDate() + direction * customDays);
  else if (cycle === "week") date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7 + direction * 7);
  else {
    date.setUTCDate(1);
    if (cycle === "year") { date.setUTCMonth(0); date.setUTCFullYear(date.getUTCFullYear() + direction); }
    else date.setUTCMonth(cycle === "quarter" ? Math.floor(date.getUTCMonth() / 3) * 3 + direction * 3 : date.getUTCMonth() + direction);
  }
  return date.toISOString().slice(0, 10);
}

export function chartPeriodIds(value: SalesReport) {
  return value.trend_period_ids.filter(id => value.query.cycle === "custom" || value.query.trend_basis !== "calendar" || value.periods.find(p => p.window.period_id === id)!.window.is_full_calendar_period);
}


type ReturnRatio = components["schemas"]["ReportReturnSalesRatio"];
export const returnRatioLabel = (ratio: ReturnRatio | null | undefined) => ratio?.value == null ? "—" : conversionPercent(ratio.value);
export function returnRatioHint(ratio: ReturnRatio | null | undefined): string {
  const state = !ratio ? "当前响应未提供退销比。" : ratio.null_reason === "zero_sales" ? "同期销量为零，无法计算。" : ratio.null_reason ? "销量或退货数量未知，无法计算。" : ratio.is_partial ? "按已观察的部分数据计算。" : "按本次所选范围计算。";
  return `${state}同期退销比 = 期间退货件数 ÷ 同期销量；退货可能来自此前订单，不是订单最终退货率，可以超过100%。`;
}
