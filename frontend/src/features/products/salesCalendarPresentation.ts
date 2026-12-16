import { scaleSequential, scaleSequentialQuantile } from "d3-scale";
import { interpolateRgbBasis } from "d3-interpolate";
import type { ReportCalendar } from "./salesReportsApi";
import { quantity } from "./salesReportPresentation";

type CalendarDay = ReportCalendar["days"][number];
export type CalendarView = "units" | "returns" | "business_coverage" | "return_coverage";
export const blue = ["#d5efff", "#8ec8f6", "#0090ff", "#0d74ce"];
export const orange = ["#ffdfb5", "#f5ae73", "#f76b15", "#cc4e00"];
export type CalendarColorMode = "distribution" | "quantity";
export function calendarColorScale(values: (number | null)[], view: CalendarView, mode: CalendarColorMode) {
  const observed = values.filter((value): value is number => value !== null && value > 0).sort((a, b) => a - b);
  const palette = view === "units" ? blue : orange;
  const interpolate = interpolateRgbBasis(palette);
  const min = observed[0] ?? 0;
  const max = observed.at(-1) ?? 0;
  const scale = mode === "distribution"
    ? scaleSequentialQuantile<string>(interpolate).domain(observed)
    : scaleSequential<string>(interpolate).domain([min, max]).clamp(true);
  return { min, max, palette, color: (value: number) => min === max ? interpolate(.5) : scale(value),
    stops: min === max ? [{ color: interpolate(.5), value: min }] : [0, .25, .5, .75, 1].map(fraction => ({ color: interpolate(fraction),
      value: mode === "distribution" ? observed[Math.round((observed.length - 1) * fraction)] ?? 0 : Math.round(min + (max - min) * fraction) })) };
}
export function calendarCell(day: CalendarDay | undefined, view: CalendarView, scale: ReturnType<typeof calendarColorScale>) {
  const coverage = view === "business_coverage" || view === "return_coverage";
  const metric = view === "units" || view === "business_coverage" ? "units" : "returns";
  if (!day) return { color: "#ffffff", status: "未纳入统计", partial: false };
  const published = metric === "units" ? day.business_published : day.return_published;
  if (coverage) return { color: published ? "#218358" : "#fff8c5", status: published ? "已发布" : "缺报", partial: false };
  const value = day.values[metric];
  const q = day.quality[metric];
  if (value === null) return { color: "#fff8c5", status: q.value_state === "identity_unmapped" ? "身份未映射" : "数量未知", partial: q.is_partial };
  return { color: value === 0 ? "#f0f0f3" : scale.color(value), status: `${quantity(value)}${q.is_partial ? " · 部分数据" : ""}`, partial: q.is_partial };
}
