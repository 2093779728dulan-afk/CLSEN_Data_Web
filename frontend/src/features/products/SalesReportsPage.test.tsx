import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../../api/client";
import type { components } from "../../api/generated";
import type { ReportCalendar, ReportQuery, ReportRanking, SalesReport } from "./salesReportsApi";
import { calendarCell, calendarColorScale } from "./salesCalendarPresentation";
import { quantityDifference, shiftPeriod } from "./salesReportPresentation";

const api = vi.hoisted(() => ({ report: vi.fn(), calendar: vi.fn(), sources: vi.fn(), quality: vi.fn(), brief: vi.fn(), styles: vi.fn(), sku: vi.fn(), generation: 1, charts: vi.fn(), ranking: vi.fn() }));
vi.mock("./salesReportsApi", () => ({ readReport: api.report, readReportBrief: api.brief, readReportSources: api.sources, readReportQuality: api.quality, readReportRanking: api.ranking, readReportCalendar: api.calendar }));
vi.mock("./productAnalyticsApi", async importOriginal => ({ ...await importOriginal<typeof import("./productAnalyticsApi")>(), loadStyleChoices: api.styles, loadSkuChoices: api.sku }));
vi.mock("./salesAnalysisApi", () => ({ loadSalesAnalysis: api.sku }));
// SVG geometry is checked in the real browser; JSDOM covers report selection and quality.
vi.mock("react-apexcharts", () => ({ default: (props: unknown) => { api.charts(props); return null; } }));
vi.mock("../../app/AuthzGenerationContext", () => ({ useAuthzGeneration: () => ({ generation: api.generation }) }));
import { SalesReportsPage } from "./SalesReportsPage";
import { SalesCenterNavigation } from "./SalesCenterNavigation";

it("keeps a whole style on aggregate while curve choices are drafted and bounded at five", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => {
    const value = leanSkuReport(q);
    value.selected_entity_count = 54;
    value.entities = Array.from({ length: 6 }, (_, i) => ({ ...value.entities[0]!, entity_id: `sku:${201 + i}`, sku_id: String(201 + i), standard_size: `S${i}` }));
    return Promise.resolve(value);
  });
  show("/products/reports?cycle=month&anchor_date=2026-09-15&style_ids=10&dimension=sku&chart_view=trend");
  expect(await screen.findByLabelText("图表显示范围")).toHaveTextContent("范围合计");
  expect(screen.getByLabelText("图表显示范围")).toHaveTextContent("54个SKU");
  const before = api.report.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: /选择图中曲线/ }));
  const dialog = await screen.findByRole("dialog", { name: "选择图中曲线" });
  for (let i = 0; i < 5; i++) fireEvent.click(within(dialog).getByRole("checkbox", { name: `DEMO-10 · White / S${i}` }));
  expect(within(dialog).getByRole("checkbox", { name: "DEMO-10 · White / S5" })).toBeDisabled();
  expect(api.report.mock.calls.length).toBe(before);
  fireEvent.click(within(dialog).getByRole("button", { name: "应用曲线" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "选择图中曲线" })).not.toBeInTheDocument());
  expect(screen.getByLabelText("图表显示范围")).toHaveTextContent("5条SKU曲线");
  expect(screen.getByLabelText("current-url")).toHaveTextContent("style_ids=10");
  expect(screen.getByLabelText("current-url")).not.toHaveTextContent("sku_ids=");
});

it("labels a whole style SKU report without borrowing the first variant's colour or size", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => Promise.resolve(leanSkuReport(q)));
  show("/products/reports?cycle=month&anchor_date=2026-09-15&style_ids=10&dimension=sku");
  expect(await screen.findByRole("button", { name: "移除 DEMO-10 · 全部SKU" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "移除 DEMO-10 · White / XS" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "选择款式 / SKU" }));
  const picker = await screen.findByRole("dialog", { name: "选择款式与SKU" });
  expect(await within(picker).findByRole("button", { name: "DEMO-10 · 全部SKU" })).toBeVisible();
  fireEvent.click(within(picker).getByRole("button", { name: "关闭选择款式与SKU" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "选择款式与SKU" })).not.toBeInTheDocument());
});

function report(query: Partial<ReportQuery>): SalesReport {
  const facts = (n: number | null): components["schemas"]["ReportFacts"] => {
    const q: components["schemas"]["ReportMetricQuality"] = { value_state: n === null ? "missing_report" : n === 0 ? "zero" : "observed", null_reason: n === null ? "no_observed_reports" : null, is_partial: true, observed_days: n === null ? 0 : 1, expected_days: 7, source_completeness: "partial" };
    return { values: { units: n, returns: n }, quality: { units: q, returns: q }, return_reasons: n && n > 1 ? [{ code: "APPAREL_TOO_SMALL", label: "尺码偏小", quantity: n - 1, label_status: "mapped", share_of_observed_returns: String((n - 1) / n) }, { code: "APPAREL_COLOR", label: "颜色与预期不符", quantity: 1, label_status: "mapped", share_of_observed_returns: String(1 / n) }] : n ? [{ code: "APPAREL_TOO_SMALL", label: "尺码偏小", quantity: n, label_status: "mapped", share_of_observed_returns: "1" }] : [] };
  };
  const period = (from: string, to: string, n: number | null): components["schemas"]["ReportPeriod"] => ({ window: { period_id: `${from}:${to}`, label: from.slice(0, 4), from_date: from, to_date: to, calendar_to_date: to, is_open: false, is_full_calendar_period: true }, facts: facts(n), coverage: { business_report: { published_days: n === null ? 0 : 1, expected_days: 7, missing_dates: [] }, return_report: { published_days: n === null ? 0 : 1, expected_days: 7, missing_dates: [] } } });
  const baseline = period("2025-01-01", "2025-12-31", null);
  const current = period("2026-01-01", "2026-12-31", 3);
  const comparison: components["schemas"]["PeriodComparison"] = { alignment: "full_calendar_periods", equal_days: true, current_period_id: current.window.period_id, baseline_period_id: baseline.window.period_id, units: { comparable: false, change_ratio: null, observed_difference: null, limitations: ["quantity_missing"] }, returns: { comparable: false, change_ratio: null, observed_difference: null, limitations: ["quantity_missing"] } };
  const entity: components["schemas"]["ReportEntity"] = { entity_id: "style:10", style_id: "10", style_code: "DEMO-10", sku_id: null, standard_color: null, standard_size: null, label: "合成商品", status: "enabled", selected_sku_count: 1, mapped_sku_count: 1, comparison, periods: { [baseline.window.period_id]: facts(null), [current.window.period_id]: facts(0) } };
  const ranking = (metric: "units" | "returns", direction: "asc" | "desc"): components["schemas"]["QuantityRanking"] => ({ metric, direction, entries: [{ entity_id: entity.entity_id, rank: 1 }], total_eligible: 1, excluded_count: 0, has_more: false, cutoff_tie_count: 0 });
  return { site_id: "1", site_code: "synthetic", report_source_scope_id: "1", reporting_timezone: "America/Los_Angeles", as_of: "2026-12-03", snapshot: "a".repeat(64), source_reference: "b".repeat(64), query: { anchor_date: "2026-08-22", ...query }, current_period_id: current.window.period_id, baseline_period_id: baseline.window.period_id, comparison, periods: [baseline, current], trend_period_ids: [baseline.window.period_id, current.window.period_id], breakdown_period_ids: query.breakdown ? [current.window.period_id] : undefined, entities: [entity], selected_entity_count: 1, platform_identity_review: null, warnings: [], site_quality: { unmatched_business_rows: 0, unmatched_return_rows: 0, unresolved_return_rows: 0 }, rankings: { highest_units: ranking("units", "desc"), lowest_units: ranking("units", "asc"), highest_returns: ranking("returns", "desc") }, provenance: { catalog_version_id: "1", catalog_version: 1, return_dedup_snapshot_id: "1", site_config_version_id: "1", publication_members_digest: "sha256:test", publication_member_count: 28, published_member_count: 2, consistent_as_of: "2026-12-03T00:00:00Z", latest_business_report_date: "2026-08-22", latest_return_report_date: "2026-08-22", fact_basis: "current" } };
}
function Location() { const l = useLocation(); return <output aria-label="current-url">{l.pathname}{l.search}</output>; }
function leanSkuReport(q: Partial<ReportQuery>): SalesReport {
  const value = report(q);
  const entity = value.entities[0]!;
  entity.entity_id = "sku:201"; entity.sku_id = "201";
  entity.standard_color = "White"; entity.standard_size = "XS";
  value.selected_entity_count = 2;
  for (const ranking of Object.values(value.rankings)) ranking.entries = [{ entity_id: entity.entity_id, rank: 1 }];
  const bucket = { ...value.periods[1]!, window: { ...value.periods[1]!.window, period_id: "day:2026-09-06", from_date: "2026-09-06", to_date: "2026-09-06" } };
  value.periods.push(bucket); value.breakdown_period_ids = [bucket.window.period_id];
  if (q.sku_ids?.includes("201")) entity.periods[bucket.window.period_id] = { ...bucket.facts, values: { units: 2, returns: 1 } };
  return value;
}
it("loads only the highlighted SKU's missing daily facts before showing its curve", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => Promise.resolve(leanSkuReport(q)));
  show("/products/reports?cycle=month&anchor_date=2026-09-15&dimension=sku&chart_view=within");
  const card = await screen.findByRole("region", { name: "退货分析" });
  fireEvent.click(within(card).getByRole("button", { name: /联动 DEMO-10/ }));
  await waitFor(() => expect(api.report).toHaveBeenCalledWith(expect.objectContaining({ sku_ids: ["201"], entity_trend: true, entity_periods: "all" }), expect.any(AbortSignal)));
  type Chart = { series: { name: string; data: (number | null)[] }[] };
  await waitFor(() => expect(api.charts.mock.calls.some(([props]) => (props as Chart).series.some(series => typeof series.name === "string" && series.name.includes("White / XS") && series.data[0] === 1))).toBe(true));
  expect(screen.getByLabelText("current-url")).not.toHaveTextContent("sku_ids=201");
  fireEvent.click(screen.getByRole("button", { name: "查看图表数值" }));
  const values = screen.getByRole("dialog", { name: "经营周期趋势 · 退货量" });
  fireEvent.click(within(values).getByRole("button", { name: "2026-09-06" }));
  const detail = await screen.findByRole("dialog", { name: /期间明细/ });
  expect(detail).toHaveTextContent("DEMO-10 · White / XS");
  expect(detail).toHaveTextContent("销量 2 件 · 退货 1 件");
  expect(within(detail).getByRole("link", { name: "查看 DEMO-10 该期间日报" })).toHaveAttribute("href", expect.stringContaining("sku_ids=201"));
});
it.each(["unavailable", "source_changed"])("keeps unread entity facts out of the graph on %s and offers the appropriate recovery", async kind => {
  let fail = true;
  api.report.mockImplementation((q: Partial<ReportQuery>) => {
    if (q.sku_ids?.length && fail && kind === "unavailable") return Promise.reject(new ApiRequestError(503, "analytics_busy", "busy"));
    const value = leanSkuReport(q);
    if (q.sku_ids?.length && kind === "source_changed") value.provenance.return_dedup_snapshot_id = "changed";
    return Promise.resolve(value);
  });
  show("/products/reports?cycle=month&anchor_date=2026-09-15&dimension=sku&chart_view=within");
  const card = await screen.findByRole("region", { name: "退货分析" });
  fireEvent.click(within(card).getByRole("button", { name: /联动 DEMO-10/ }));
  await screen.findByText("对象走势未读取");
  if (kind === "unavailable") {
    fail = false;fireEvent.click(screen.getByRole("button", { name: "重新读取走势" }));
    await waitFor(() => expect(screen.queryByText("对象走势未读取")).not.toBeInTheDocument());
  } else {
    expect(screen.getByRole("button", { name: "刷新报告" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "重新读取走势" })).not.toBeInTheDocument();
  }
});
it("uses the scope's server ratio and switches between report and focused SKU without averaging", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => {
    const value = report(q);
    value.periods[1]!.facts.values.units = 12;
    value.return_sales_ratio = { value: "0.250000", units: 12, returns: 3, is_partial: true, null_reason: null };
    const entity = value.entities[0]!;
    entity.sku_id = "201";entity.standard_color = "White";entity.standard_size = "XS";
    entity.periods[value.current_period_id]!.values = { units: 2, returns: 3 };
    entity.return_sales_ratio = { value: "1.500000", units: 2, returns: 3, is_partial: true, null_reason: null };
    value.selected_entity_count = 2;
    return Promise.resolve(value);
  });
  show("/products/reports?cycle=custom&from_date=2026-08-30&to_date=2026-11-28&anchor_date=2026-11-28&dimension=sku&sku_ids=201&return_basis=report_date");
  const card = await screen.findByRole("region", { name: "退货分析" });
  const summary = within(card).getByLabelText("同期退销比");
  expect(summary).toHaveTextContent("25.00%");
  expect(api.report).toHaveBeenCalledWith(expect.objectContaining({ include_return_sales_ratio: true, cycle: "custom", from_date: "2026-08-30", to_date: "2026-11-28", dimension: "sku", sku_ids: ["201"], return_basis: "report_date" }), expect.any(AbortSignal));
  fireEvent.click(within(card).getByRole("button", { name: /联动 DEMO-10/ }));
  expect(summary).toHaveTextContent("150.00%");
  fireEvent.click(within(card).getByRole("button", { name: "清除联动对象" }));
  expect(summary).toHaveTextContent("25.00%");
  expect(api.report).toHaveBeenCalledTimes(1);
});
function brief(query: Partial<ReportQuery>) {
  const value = report(query);
  return { ...value, schema_version: "clsen-sales-brief-v1", source_reference: value.source_reference!,
    comparisons: value.comparisons ?? (value.comparison ? [value.comparison] : []),
    returned_entity_count: 0, entity_scope: "none", entities: [], rankings: {}, reasons: {},
    periods: value.periods.map(period => ({ window: period.window, values: period.facts.values, quality: period.facts.quality, coverage: period.coverage })) };
}
function show(path = "/products/reports?anchor_date=2026-08-22&chart_view=trend") {
  return render(<MemoryRouter initialEntries={[path]}><SalesReportsPage today="2026-12-03" /><Location /></MemoryRouter>);
}
async function salesRows() {
  fireEvent.click(await screen.findByRole("button", { name: "销量数量明细" }));
  return screen.findByRole("table", { name: "经营对象周期对比" });
}
async function closeSalesRows() {
  fireEvent.keyDown(screen.getByRole("dialog", { name: "销量数量明细" }), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "销量数量明细" })).not.toBeInTheDocument());
}
beforeEach(() => { api.brief.mockReset().mockImplementation((q: Partial<ReportQuery>) => Promise.resolve(brief(q))); api.ranking.mockReset().mockImplementation((q: Partial<ReportQuery>) => Promise.resolve(completeRanking(q))); api.charts.mockReset(); api.generation = 1; api.report.mockReset().mockImplementation((q: Partial<ReportQuery>) => Promise.resolve(report(q))); api.sources.mockReset(); api.calendar.mockReset().mockImplementation((query: Partial<ReportQuery>) => {
  const value = report(query);
  const year = query.anchor_date!.slice(0, 4);
  return Promise.resolve({ schema_version: "clsen-sales-calendar-v1", site_id: "1", report_source_scope_id: "1", reporting_timezone: value.reporting_timezone, as_of: value.as_of, snapshot: value.snapshot, source_reference: value.source_reference!, window: { ...value.periods[1]!.window, from_date: `${year}-01-01`, calendar_to_date: `${year}-12-31` }, provenance: value.provenance, days: [{ date: `${year}-08-22`, values: { units: 3, returns: 3 }, quality: value.periods[1]!.facts.quality, business_published: true, return_published: true }] } satisfies ReportCalendar);
}); api.styles.mockReset().mockResolvedValue({ catalog_version_id: "1", rows: [], page: 1, page_size: 50, total_rows: 0 }); });

describe("graphical sales reports", () => {
  it("shows quantity and quality before details and defers the annual read", async () => {
    let finish!: (value: SalesReport) => void;
    api.report.mockImplementation(() => new Promise<SalesReport>(resolve => { finish = resolve; }));
    show();
    const card = await screen.findByRole("region", { name: "本期销量" });
    expect(card).toHaveTextContent("部分");
    expect(screen.getByRole("progressbar", { name: "销售日报覆盖" })).toHaveAttribute("value", "1");
    expect(api.calendar).not.toHaveBeenCalled();
    expect(screen.getByText("正在读取图表与排行…")).toBeVisible();
    finish(report(api.report.mock.lastCall![0] as Partial<ReportQuery>));
    await screen.findByRole("region", { name: "退货分析" });
    await waitFor(() => expect(api.calendar).toHaveBeenCalledTimes(1));
  });
  it("discards a summary on a source conflict instead of mixing it with details", async () => {
    api.report.mockRejectedValueOnce(new ApiRequestError(409, "analytics_revision_conflict", "来源已变化"));
    show();
    await screen.findByText("报告读取失败");
    expect(screen.queryByRole("region", { name: "本期销量" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重新读取报告" }));
    await screen.findByRole("region", { name: "退货分析" });
    expect(api.brief).toHaveBeenCalledTimes(2);
  });
  it("reuses a lightweight picker result only inside the current report scope", async () => {
    api.styles.mockResolvedValue({ catalog_version_id: "1", rows: [{ style_id: "20", style_code: "SYN-20", standard_name: "测试款式" }], page: 1, page_size: 50, total_rows: 1 });
    show(); await screen.findByRole("region", { name: "退货分析" });
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole("button", { name: "选择款式 / SKU" }));
      await screen.findByRole("checkbox", { name: "SYN-20 · 测试款式" });
      fireEvent.click(screen.getByRole("button", { name: "关闭选择款式与SKU" }));
    }
    expect(api.styles).toHaveBeenCalledTimes(1);
    expect(api.styles).toHaveBeenCalledWith("1", 1, "", expect.any(AbortSignal));
  });
  it("shares an in-flight identity read when the picker is closed and reopened", async () => {
    let finish!: (value: unknown) => void;
    api.styles.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    show(); await screen.findByRole("region", { name: "退货分析" });
    fireEvent.click(screen.getByRole("button", { name: "选择款式 / SKU" }));
    await waitFor(() => expect(api.styles).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "关闭选择款式与SKU" }));
    fireEvent.click(screen.getByRole("button", { name: "选择款式 / SKU" }));
    finish({ catalog_version_id: "1", rows: [{ style_id: "20", style_code: "SYN-20", standard_name: "测试款式" }], page: 1, page_size: 50, total_rows: 1 });
    await screen.findByRole("checkbox", { name: "SYN-20 · 测试款式" });
    expect(api.styles).toHaveBeenCalledTimes(1);
  });
  it("defaults month to daily detail, preserves the selected SKU and restores the grain from the URL", async () => {
    show("/products/reports?cycle=month&anchor_date=2026-08-22&sku_ids=201&dimension=sku");
    await screen.findByRole("heading", { name: "区间内走势" });
    expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ cycle: "month", breakdown: "day", sku_ids: ["201"] }), expect.any(AbortSignal));
    expect(screen.getByRole("button", { name: "按日细分" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "按周细分" }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ breakdown: "week", sku_ids: ["201"] }), expect.any(AbortSignal)));
    expect(screen.getByLabelText("current-url")).toHaveTextContent("breakdown=week");
    fireEvent.click(screen.getByRole("button", { name: "走势" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "走势" })).toHaveAttribute("aria-pressed", "true"));
    expect((api.report.mock.calls.at(-1)?.[0] as Partial<ReportQuery>).breakdown).toBe("week");
    fireEvent.click(screen.getByRole("button", { name: "区间内走势" }));
    await screen.findByRole("heading", { name: "区间内走势" });
    expect(screen.getByRole("button", { name: "按周细分" })).toHaveAttribute("aria-pressed", "true");
  });
  it("restores yearly monthly detail without changing its report cycle", async () => {
    show("/products/reports?cycle=year&anchor_date=2026-08-22&chart_view=within&breakdown=month");
    await screen.findByRole("heading", { name: "区间内走势" });
    expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ cycle: "year", breakdown: "month" }), expect.any(AbortSignal));
  });
  it("allows changing grain after an oversized detail response", async () => {
    api.report.mockRejectedValueOnce(new ApiRequestError(413, "analytics_response_too_large", "large"));
    show("/products/reports?cycle=year&anchor_date=2026-08-22&chart_view=within&breakdown=day");
    await screen.findByText("细分结果较大，请改按周或月查看，或减少款式 / SKU。");
    fireEvent.click(screen.getByRole("button", { name: "按月细分" }));
    await screen.findByRole("heading", { name: "区间内走势" });
    expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ cycle: "year", breakdown: "month" }), expect.any(AbortSignal));
  });
  it("loads the full-year calendar eagerly and reuses it across metrics and period selection", async () => {
    const result = report({});
    const current = result.periods[1]!;
    api.calendar.mockResolvedValue({ schema_version: "clsen-sales-calendar-v1", site_id: "1", report_source_scope_id: "1", reporting_timezone: result.reporting_timezone, as_of: result.as_of, snapshot: result.snapshot, source_reference: result.source_reference!, window: current.window, provenance: result.provenance, days: [{ date: "2026-08-22", values: { units: 3, returns: 3 }, quality: current.facts.quality, business_published: true, return_published: true }] } satisfies ReportCalendar);
    show(); await screen.findByRole("region", { name: "本期销量" });
    await screen.findByRole("button", { name: "图例" });
    expect(document.querySelector("details")).toBeNull();
    const calendar = screen.getByRole("region", { name: "每日分布与日报覆盖" });
    expect(calendar.querySelectorAll("[data-calendar-date] span, [data-calendar-date] strong")).toHaveLength(0);
    expect(calendar).not.toHaveTextContent("选择日期查看数量和来源");
    fireEvent.click(screen.getByRole("button", { name: "图例" }));
    expect(await screen.findByRole("dialog", { name: "日历图例" })).toHaveTextContent("缺报不等于零");
    fireEvent.keyDown(screen.getByRole("dialog", { name: "日历图例" }), { key: "Escape" });
    expect(api.calendar).toHaveBeenCalledWith(expect.objectContaining({ cycle: "year", anchor_date: "2026-01-01", comparison: "none", trend_periods: 1 }), expect.any(AbortSignal));
    const tabs = screen.getByRole("group", { name: "日历指标" });
    for (const name of ["退货", "销售日报", "退货日报", "销量"]) fireEvent.click(within(tabs).getByRole("button", { name }));
    expect(api.calendar).toHaveBeenCalledTimes(1);
    expect(api.report).toHaveBeenCalledTimes(1);
  });
  it("keeps calendar failures distinct and allows an explicit retry", async () => {
    api.calendar.mockRejectedValue(new Error("来源版本已变化，请刷新报告"));
    show(); await screen.findByRole("region", { name: "本期销量" });
    await screen.findByText("每日分布读取失败，请重试。");
    expect(screen.getByRole("region", { name: "本期销量" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "重试日历" }));
    await waitFor(() => expect(api.calendar).toHaveBeenCalledTimes(2));
  });
  it("refreshes the report on calendar revision conflicts instead of retrying a stale snapshot", async () => {
    api.calendar.mockRejectedValueOnce(new ApiRequestError(409, "analytics_revision_conflict", "changed"));
    show(); await screen.findByRole("region", { name: "本期销量" });
    fireEvent.click(await screen.findByRole("button", { name: "重试日历" }));
    await waitFor(() => expect(api.report).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(api.calendar).toHaveBeenCalledTimes(2));
  });
  it("distinguishes calendar missing, observed zero, positive quantity and publication state", () => {
    const q = report({}).periods[1]!.facts.quality;
    const base: ReportCalendar["days"][number] = { date: "2026-08-22", values: { units: 0, returns: null }, quality: q, business_published: true, return_published: false };
    const scale = calendarColorScale([1, 5, 10, 20], "units", "distribution");
    expect(calendarCell(base, "units", scale)).toMatchObject({ status: "0 件 · 部分数据", color: "#f0f0f3" });
    expect(calendarCell(base, "returns", scale).status).toBe("数量未知");
    expect(calendarCell(base, "business_coverage", scale).status).toBe("已发布");
    expect(calendarCell(base, "return_coverage", scale).status).toBe("缺报");
    expect(calendarCell(undefined, "units", scale).status).toBe("未纳入统计");
    expect(calendarCell({ ...base, values: { units: 10, returns: 10 } }, "units", scale).color).not.toBe(calendarCell(base, "units", scale).color);
  });
  it("uses composition for few return reasons and quantities for zero-heavy rankings", async () => {
    show(); await screen.findByRole("region", { name: "本期销量" });
    expect(screen.getByRole("img", { name: "退货原因占比" })).toBeVisible();
    const reasons = screen.getByRole("list", { name: "退货原因排行" });
    expect(reasons).toHaveTextContent("尺码偏小2 件66.7%");
    expect(reasons).toHaveTextContent("颜色与预期不符1 件33.3%");
    expect(screen.queryByRole("heading", { name: "销量最低" })).not.toBeInTheDocument();
    expect(await salesRows()).toHaveTextContent("0 件");
    await closeSalesRows();
    expect(screen.getByRole("region", { name: "期间数量比较" }).querySelector('[class*="barTrack"]')).toBeNull();
  });
  it("closes settings with Escape and leaves the applied report unchanged", async () => {
    show(); await screen.findByRole("region", { name: "本期销量" });
    fireEvent.click(screen.getByRole("button", { name: "更多设置" }));
    const dialog = await screen.findByRole("dialog", { name: "更多设置" });
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: "趋势周期数" }), { target: { value: "12" } });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.report).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "更多设置" }));
    expect(await screen.findByRole("spinbutton", { name: "趋势周期数" })).toHaveValue(6);
  });
  it("applies multiple baseline modes and a chosen date in one request", async () => {
    show(); await screen.findByRole("region", { name: "本期销量" });
    fireEvent.click(screen.getByRole("button", { name: /比较期间 ·/ }));
    const dialog = await screen.findByRole("dialog", { name: "比较期间" });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "去年同期" }));
    fireEvent.change(within(dialog).getByLabelText("添加指定历史期间"), { target: { value: "2026-07-14" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "添加期间" }));
    expect(api.report).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "应用比较" }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ comparison_modes: ["previous", "year_over_year"], comparison_dates: ["2026-07-13"] }), expect.any(AbortSignal)));
    expect(api.report).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("drafts several SKU choices without refetching the report until apply", async () => {
    api.styles.mockResolvedValue({ catalog_version_id: "1", rows: [{ style_id: "20", style_code: "SYN-20", standard_name: "测试款式" }], page: 1, page_size: 50, total_rows: 1 });
    api.sku.mockResolvedValue({ catalog_version_id: "1", style: { style_code: "SYN-20" }, variants: [{ sku_id: "201", standard_color: "Black", standard_size: "M" }, { sku_id: "202", standard_color: "Black", standard_size: "L" }] });
    show(); await screen.findByRole("region", { name: "本期销量" });
    fireEvent.click(screen.getByRole("button", { name: "选择款式 / SKU" }));
    const dialog = await screen.findByRole("dialog", { name: "选择款式与SKU" });
    fireEvent.click(within(dialog).getByRole("button", { name: "按颜色 / 尺码 SKU" }));
    await within(dialog).findByRole("option", { name: "SYN-20 · 测试款式" });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "添加指定SKU的款式" }), { target: { value: "20" } });
    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "SYN-20 · Black · M" }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "SYN-20 · Black · L" }));
    expect(api.report).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "应用选择" }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ dimension: "sku", sku_ids: ["201", "202"] }), expect.any(AbortSignal)));
    expect(api.report).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "期间对比" }));
    expect(await screen.findByRole("heading", { name: "多期间对比" })).toBeVisible();
  });
  it("preserves missing periods, real zero and full year labels without financial metrics", async () => {
    show();
    expect(await screen.findByRole("region", { name: "本期销量" })).toHaveTextContent("3 件");
    expect(screen.getByRole("region", { name: "期间数量比较" })).toHaveTextContent("未知");
    expect(await salesRows()).toHaveTextContent("0 件");
    await closeSalesRows();
    expect(screen.getByRole("img", { name: /经营周期趋势/ })).toHaveTextContent("2025");
    expect(screen.queryByText(/销售额|平均单价|金额/)).not.toBeInTheDocument();
    expect(api.styles).not.toHaveBeenCalled(); expect(api.sources).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "经营总览" })).toHaveAttribute("aria-current", "page");
  });
  it("changes presentation without another report request and keeps period choices in the URL", async () => {
    show(); await screen.findByRole("region", { name: "本期销量" });
    fireEvent.click(within(screen.getByRole("group", { name: "趋势指标" })).getByRole("button", { name: "退货量" }));
    expect(screen.getByRole("img", { name: /经营周期趋势 · 退货/ })).toBeVisible();
    expect(api.report).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "月报" }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ cycle: "month" }), expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: /比较期间 ·/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "上期" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "去年同期" }));
    fireEvent.click(screen.getByRole("button", { name: "应用比较" }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ comparison: "year_over_year", cycle: "month" }), expect.any(AbortSignal)));
    expect(screen.getByLabelText("current-url")).toHaveTextContent("metric=returns");
  });
  it("drills ranking by stable style ID while retaining period and comparison", async () => {
    show("/products/reports?anchor_date=2026-08-22&cycle=quarter&comparison=year_over_year");
    const ranking = await salesRows();
    fireEvent.click(within(ranking).getByRole("button", { name: "查看 DEMO-10 趋势" }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ style_ids: ["10"], dimension: "sku", cycle: "quarter", comparison: "year_over_year" }), expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "清空对象" }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ dimension: "style" }), expect.any(AbortSignal)));
    expect(api.report.mock.lastCall?.[0]).not.toHaveProperty("style_ids");
  });
  it("keeps the new summary when detail loading fails and supports explicit retry", async () => {
    show(); await screen.findByRole("region", { name: "本期销量" });
    api.report.mockRejectedValueOnce(new Error("synthetic offline"));
    fireEvent.click(screen.getByRole("button", { name: "年报" }));
    await screen.findByText("图表与排行读取失败");
    expect(screen.getByRole("region", { name: "本期销量" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "重新读取报告" }));
    expect(await screen.findByRole("region", { name: "本期销量" })).toBeVisible();
  });
  it("binds source reads to the displayed snapshot and does not show another scope's old facts", async () => {
    const view = show(); await screen.findByRole("region", { name: "本期销量" });
    api.sources.mockResolvedValue({ page: 1, total_items: 0, items: [], has_more: false });
    fireEvent.click(screen.getByRole("button", { name: "查看来源与覆盖" }));
    fireEvent.click(screen.getByRole("button", { name: "核对发布来源" }));
    await waitFor(() => expect(api.sources).toHaveBeenCalledWith(expect.objectContaining({ expected_snapshot: "a".repeat(64), as_of: "2026-12-03" })));
    api.report.mockImplementation(() => new Promise(() => {})); api.brief.mockImplementation(() => new Promise(() => {})); api.generation = 2;
    view.rerender(<MemoryRouter initialEntries={["/products/reports"]}><SalesReportsPage today="2026-12-03" /><Location /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByText("正在读取全年分布…")).not.toBeInTheDocument());
    expect(screen.queryByRole("region", { name: "本期销量" })).not.toBeInTheDocument();
  });
  it("returns from daily drill-in through the existing overview tab without losing report filters", () => {
    const reportUrl = "/products/reports?cycle=month&sku_ids=201&comparison=year_over_year";
    render(<MemoryRouter initialEntries={[{ pathname: "/products/daily", search: "?from=2026-08-22&to=2026-08-22", state: { reportUrl } }]}><SalesCenterNavigation /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "经营总览" })).toHaveAttribute("href", reportUrl);
  });
  it("marks legacy daily bookmarks as daily navigation", () => {
    render(<MemoryRouter initialEntries={["/products?from=2026-08-01&to=2026-08-22"]}><SalesCenterNavigation /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "数据明细" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "经营总览" })).not.toHaveAttribute("aria-current");
  });
  it("moves across short months, year boundaries and invalid date input without month overflow", () => {
    expect(shiftPeriod("2026-03-31", "month", -1)).toBe("2026-02-01");
    expect(shiftPeriod("2026-01-31", "quarter", -1)).toBe("2025-10-01");
    expect(shiftPeriod("2024-02-29", "year", 1)).toBe("2025-01-01");
    expect(shiftPeriod("2026-01-02", "week", -1)).toBe("2025-12-22");
    expect(shiftPeriod("2026-02-28", "quarter", 1)).toBe("2026-04-01");
    expect(shiftPeriod("invalid", "week", -1)).toBe("invalid");
  });
  it("allows an already started next week and stops at the chosen reporting cutoff", async () => {
    show("/products/reports?anchor_date=2026-08-22&as_of=2026-08-26");
    await screen.findByRole("region", { name: "本期销量" });
    expect(screen.getByRole("button", { name: "下一期" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "下一期" }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ anchor_date: "2026-08-24", as_of: "2026-08-26" }), expect.any(AbortSignal)));
    expect(screen.getByRole("button", { name: "下一期" })).toBeDisabled();
  });
});

it("uses the resolved report dates and stable IDs for both daily entry points", async () => {
  show("/products/reports?cycle=year&anchor_date=2026-08-22&as_of=2026-12-03&style_ids=10&sku_ids=21&sku_ids=22&return_basis=report_date");
  await screen.findByRole("region", { name: "本期销量" });
  for (const name of ["数据明细", "查看日报总表"]) {
    const link = screen.getByRole("link", { name });
    const url = new URL(link.getAttribute("href")!, "http://localhost");
    expect(url.pathname).toBe("/products/daily");
    expect(url.searchParams.get("from")).toBe("2026-01-01");
    expect(url.searchParams.get("to")).toBe("2026-12-31");
    expect(url.searchParams.getAll("sku_ids")).toEqual(["21", "22"]);
    expect(url.searchParams.getAll("style_ids")).toEqual(["10"]);
    expect(url.searchParams.get("return_basis")).toBe("report_date");
  }
});
it("switches a single trend area between lines and columns without another report read", async () => {
  show(); await screen.findByRole("region", { name: "本期销量" });
  expect(screen.queryByRole("heading", { name: "周期销量" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "周期数量" }));
  expect(screen.getByRole("button", { name: "周期数量" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "走势" }));
  expect(api.report).toHaveBeenCalledTimes(1);
});

it("uses server-aligned trend modes and preserves them in the URL", async () => {
  show(); await screen.findByRole("region", { name: "本期销量" });
  expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ trend_basis: "same_elapsed" }), expect.any(AbortSignal));
  fireEvent.click(screen.getByRole("button", { name: "完整周期" }));
  await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ trend_basis: "calendar" }), expect.any(AbortSignal)));
  expect(screen.getByLabelText("current-url")).toHaveTextContent("trend_basis=calendar");
});
it("shows separate publication dates and reads only the requested brief sections", async () => {
  show(); await screen.findByRole("region", { name: "本期销量" });
  await waitFor(() => expect(screen.getByRole("button", { name: "给 Agent 的报告" })).toBeEnabled());
  api.brief.mockResolvedValue({ schema_version: "clsen-sales-brief-v1", source_reference: "b".repeat(64) });
  fireEvent.focus(screen.getByText(/查询截止 2026-12-03/, { selector: "span" }));
  expect(await screen.findByRole("tooltip")).toHaveTextContent("销售来源至 2026-08-22；退货来源至 2026-08-22");
  fireEvent.blur(screen.getByText(/查询截止 2026-12-03/, { selector: "span" }));
  fireEvent.click(screen.getByRole("button", { name: "给 Agent 的报告" }));
  fireEvent.click(screen.getByRole("button", { name: "读取精简报告" }));
  await waitFor(() => expect(api.brief).toHaveBeenCalledWith(expect.objectContaining({ sections: ["summary"], expected_source: "b".repeat(64) })));
  expect(await screen.findByLabelText("精简报告")).toHaveTextContent("clsen-sales-brief-v1");
  api.brief.mockRejectedValueOnce(new ApiRequestError(409, "analytics_revision_conflict", "source changed"));
  fireEvent.click(screen.getByRole("button", { name: "读取精简报告" }));
  expect(await screen.findByText("来源已变化，请刷新当前报告后重新读取。")).toBeVisible();
  expect(screen.queryByLabelText("精简报告", { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "复制报告" })).not.toBeInTheDocument();
});
it("applies shortcut periods and removes a visible object without dropping comparison", async () => {
  show("/products/reports?style_ids=10&comparison=year_over_year");
  await screen.findByRole("region", { name: "本期销量" });
  fireEvent.click(screen.getByRole("button", { name: "移除 DEMO-10" }));
  await waitFor(() => { expect(api.report.mock.calls.at(-1)?.[0]).toMatchObject({ comparison: "year_over_year" }); expect(api.report.mock.calls.at(-1)?.[0]).not.toHaveProperty("style_ids"); });
  fireEvent.click(screen.getByRole("button", { name: /2026 · 周报/ }));
  fireEvent.click(screen.getByRole("button", { name: "最近12周" }));
  await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ cycle: "week", trend_periods: 12, anchor_date: "2026-12-03" }), expect.any(AbortSignal)));
});

it("opens an exact trend window from accessible chart values and retains object scope", async () => {
  show("/products/reports?style_ids=10&return_basis=report_date&chart_view=trend");
  await screen.findByRole("region", { name: "本期销量" });
  fireEvent.click(screen.getAllByRole("button", { name: "查看图表数值" })[0]!);
  const values = screen.getByRole("dialog");
  fireEvent.click(within(values).getByRole("button", { name: "2025" }));
  const detail = await screen.findByRole("dialog", { name: "2025 · 期间明细" });
  expect(detail).toHaveTextContent("2025-01-01 ～ 2025-12-31");
  const link = within(detail).getByRole("link", { name: "查看 DEMO-10 该期间日报" });
  expect(link).toHaveAttribute("href", expect.stringContaining("style_ids=10"));
  expect(link).toHaveAttribute("href", expect.stringContaining("return_basis=report_date"));
});

it("distinguishes an open-only complete-period view from missing data", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => { const value = report(q); value.trend_period_ids = [value.current_period_id]; value.periods[1]!.window.is_open = true; value.periods[1]!.window.is_full_calendar_period = false; return Promise.resolve(value); });
  show(); await screen.findByRole("region", { name: "本期销量" });
  fireEvent.click(screen.getByRole("button", { name: "完整周期" }));
  expect(await screen.findByRole("heading", { name: "尚无已结束的趋势期间" })).toBeVisible();
  expect(screen.getByRole("button", { name: "查看图表数值" })).toBeDisabled();
});

it("keeps the annual calendar while switching periods and reloads only for year or object changes", async () => {
  show("/products/reports?cycle=week&anchor_date=2026-08-22&as_of=2026-12-03&sku_ids=201&comparison=year_over_year");
  await screen.findByRole("region", { name: "本期销量" });
  await screen.findByRole("button", { name: "图例" });
  expect(api.calendar).toHaveBeenCalledTimes(1);
  for (const name of ["月报", "季报", "年报"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    await screen.findByRole("region", { name: "本期销量" });
  }
  expect(api.calendar).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "上一期" }));
  await waitFor(() => expect(api.calendar).toHaveBeenCalledTimes(2));
  expect(api.calendar).toHaveBeenLastCalledWith(expect.objectContaining({ cycle: "year", anchor_date: "2025-01-01", sku_ids: ["201"], as_of: "2026-12-03", comparison: "none" }), expect.any(AbortSignal));
  fireEvent.click(screen.getByRole("button", { name: "清空对象" }));
  await waitFor(() => expect(api.calendar).toHaveBeenCalledTimes(3));
  expect(api.calendar.mock.lastCall?.[0]).not.toHaveProperty("expected_snapshot");
  expect((api.calendar.mock.lastCall?.[0] as Partial<ReportQuery>).sku_ids).toBeUndefined();
  await screen.findByRole("region", { name: "本期销量" });
});
it("reloads the calendar when a newly read report changes source", async () => {
  show(); await screen.findByRole("button", { name: "图例" });
  expect(api.calendar).toHaveBeenCalledTimes(1);
  api.report.mockImplementation((q: Partial<ReportQuery>) => Promise.resolve({ ...report(q), source_reference: "c".repeat(64) }));
  fireEvent.click(screen.getByRole("button", { name: "下一期" }));
  await waitFor(() => expect(api.calendar).toHaveBeenCalledTimes(2));
});

it("refreshes the annual data on explicit report refresh even with unchanged source", async () => {
  api.quality.mockRejectedValue(new ApiRequestError(409, "quality_error", "failure"));
  show(); await screen.findByRole("button", { name: "图例" });
  fireEvent.click(screen.getByRole("button", { name: /已结束 · 部分数据/ }));
  const dialog = await screen.findByRole("dialog", { name: "数据质量与排除说明" });
  await within(dialog).findByText("质量明细未读取");
  fireEvent.click(within(dialog).getByRole("button", { name: "刷新当前报告" }));
  await waitFor(() => expect(api.report).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(api.calendar).toHaveBeenCalledTimes(2));
});

it("uses short quantity comparison wording and keeps comparison values in the chart", async () => {
  expect([3, -3, 0, null].map(quantityDifference)).toEqual(["+3 件", "−3 件", "=0 件", "—"]);
  show(); await screen.findByRole("region", { name: "本期销量" });
  expect(screen.queryByRole("button", { name: "刷新报告" })).not.toBeInTheDocument();
  await salesRows();
  expect(screen.getByRole("columnheader", { name: "销量对比" })).toBeVisible();
  expect(screen.queryByRole("columnheader", { name: "各期间销量差值" })).not.toBeInTheDocument();
  await closeSalesRows();
  fireEvent.click(screen.getByRole("button", { name: "期间对比" }));
  const comparison = screen.getByRole("region", { name: "期间数量比较" });
  expect(within(comparison).queryByRole("button", { name: "查看图表数值" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "退货原因构成" })).not.toHaveTextContent("件");
});

it("adapts continuous colors to observed positive quantities without letting outliers flatten the distribution", () => {
  const scale = calendarColorScale([null, 0, 10, 11, 12, 13, 10000], "units", "distribution");
  expect(scale.min).toBe(10); expect(scale.max).toBe(10000);
  expect(new Set([10, 11, 12, 13].map(scale.color)).size).toBe(4);
  const same = calendarColorScale([5, 5, 5], "returns", "distribution");
  expect(same.stops).toEqual([{ color: same.color(5), value: 5 }]);
  expect(same.color(5)).not.toBe(scale.color(5));
});

it("uses one chart for trend and comparison with chronological labels and stable current identity", async () => {
  show(); await screen.findByRole("region", { name: "本期销量" });
  fireEvent.click(screen.getByRole("button", { name: "期间对比" }));
  const comparison = screen.getByRole("region", { name: "期间数量比较" });
  expect(within(comparison).getAllByRole("img")).toHaveLength(1);
  expect(within(comparison).getByRole("img")).toHaveTextContent("比较 2025、本期 2026");
  expect(screen.queryByRole("heading", { name: "本期与比较期间" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "排行对象数量明细" })).not.toBeInTheDocument();
  expect(api.report).toHaveBeenCalledTimes(1);
});

it("drafts thirty comparison periods with one apply and caps only additional choices", async () => {
  show("/products/reports?cycle=custom&anchor_date=2026-11-28&from_date=2026-11-28&to_date=2026-11-28&as_of=2026-12-02");
  await screen.findByRole("region", { name: "本期销量" });
  fireEvent.click(screen.getByRole("button", { name: /比较期间 ·/ }));
  const picker = await screen.findByRole("dialog", { name: "比较期间" });
  fireEvent.click(within(picker).getByRole("button", { name: "前30期" }));
  expect(picker).toHaveTextContent("30 / 30");
  expect(within(picker).getByRole("button", { name: "添加期间" })).toBeDisabled();
  expect(within(picker).getByRole("checkbox", { name: "去年同日" })).toBeDisabled();
  expect(api.report).toHaveBeenCalledTimes(1);
  fireEvent.click(within(picker).getByRole("button", { name: "移除历史期间 2026-11-27" }));
  expect(within(picker).getByRole("button", { name: "添加期间" })).toBeEnabled();
  fireEvent.click(within(picker).getByRole("button", { name: "前30期" }));
  fireEvent.click(within(picker).getByRole("button", { name: "应用比较" }));
  await waitFor(() => expect(api.report).toHaveBeenCalledTimes(2));
  const query = api.report.mock.lastCall?.[0] as Partial<ReportQuery>;
  expect(query.comparison_dates).toHaveLength(30);
  expect(query.comparison).toBe("none");
  expect(query.comparison_dates?.[0]).toBe("2026-11-27");
  expect(query.comparison_dates?.at(-1)).toBe("2026-10-29");
});

it("links sales and return objects locally and selects server-ranked return reasons", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => {
    const value = report(q); const id = value.current_period_id;
    const first = value.entities[0]!;
    const second = structuredClone(first); second.entity_id = "style:20"; second.style_id = "20"; second.style_code = "DEMO-20";
    first.periods[id] = structuredClone(value.periods[1]!.facts);
    first.periods[id].values.returns = 2; first.periods[id].return_reasons = [{ ...value.periods[1]!.facts.return_reasons[0]!, quantity: 2 }];
    second.periods[id] = structuredClone(value.periods[1]!.facts);
    second.periods[id].values.returns = 1; second.periods[id].return_reasons = [{ ...value.periods[1]!.facts.return_reasons[1]!, quantity: 1 }];
    value.entities.push(second); value.selected_entity_count = 2;
    value.rankings.highest_returns!.entries = [{ entity_id: first.entity_id, rank: 1 }, { entity_id: second.entity_id, rank: 2 }];
    value.rankings.highest_returns!.total_eligible = 2;
    value.reason_rankings = value.periods[1]!.facts.return_reasons.map((reason, i) => ({ code: reason.code, label: reason.label, ranking: { ...value.rankings.highest_returns!, entries: [{ entity_id: i ? second.entity_id : first.entity_id, rank: 1 }] } }));
    return Promise.resolve(value);
  });
  show(); await screen.findByRole("region", { name: "退货分析" });
  fireEvent.click(screen.getByRole("button", { name: "选择理由 颜色与预期不符" }));
  const reasonRank = screen.getByRole("list", { name: "退货理由对象排行" });
  expect(reasonRank).toHaveTextContent("DEMO-201 件");
  fireEvent.click(within(reasonRank).getByRole("button"));
  expect(screen.getByRole("region", { name: "退货分析" })).toHaveTextContent("DEMO-20");
  expect(screen.getByRole("list", { name: "退货原因排行" })).toHaveTextContent("颜色与预期不符");
  expect(screen.getByRole("list", { name: "退货原因排行" })).not.toHaveTextContent("尺码偏小");
  expect(api.report).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "退货数量明细" }));
  expect(screen.getByRole("dialog", { name: "退货数量明细" })).toHaveTextContent("DEMO-20");
});
it("applies explicit custom dates to the entire report and preserves them for Agent and daily entry", async () => {
  show("/products/reports?cycle=custom&anchor_date=2026-11-01&from_date=2026-11-23&to_date=2026-11-28&as_of=2026-12-03&sku_ids=201");
  await screen.findByRole("region", { name: "本期销量" });
  expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ cycle: "custom", anchor_date: "2026-11-28", from_date: "2026-11-23", to_date: "2026-11-28", sku_ids: ["201"] }), expect.any(AbortSignal));
  fireEvent.click(screen.getByRole("button", { name: "给 Agent 的报告" }));
  fireEvent.click(screen.getByRole("button", { name: "读取精简报告" }));
  await waitFor(() => expect(api.brief).toHaveBeenLastCalledWith(expect.objectContaining({ cycle: "custom", from_date: "2026-11-23", to_date: "2026-11-28" })));
});

it("shows a recoverable API error for a custom URL missing bounds instead of crashing the page", async () => {
  api.brief.mockRejectedValueOnce(new Error("请选择开始和结束日期"));
  show("/products/reports?cycle=custom&anchor_date=2026-11-28");
  expect(await screen.findByText("报告读取失败")).toBeVisible();
  expect(screen.getByRole("button", { name: "重新读取报告" })).toBeVisible();
});

it("uses the existing custom-day contract for the daily entry and weekday comparison", async () => {
  show("/products/reports?cycle=week&anchor_date=2026-11-28&as_of=2026-12-02&sku_ids=11");
  await screen.findByRole("region", { name: "本期销量" });
  fireEvent.click(screen.getByRole("button", { name: "日报" }));
  await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ cycle: "custom", from_date: "2026-11-28", to_date: "2026-11-28", sku_ids: ["11"] }), expect.any(AbortSignal)));
  fireEvent.click(screen.getByRole("button", { name: /比较期间 ·/ }));
  const picker = screen.getByRole("dialog", { name: "比较期间" });
  expect(within(picker).getByRole("checkbox", { name: "昨天" })).toBeChecked();
  fireEvent.click(within(picker).getByRole("checkbox", { name: "上周同日" }));
  fireEvent.click(within(picker).getByRole("checkbox", { name: "去年同日" }));
  fireEvent.click(within(picker).getByRole("button", { name: "应用比较" }));
  await waitFor(() => expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ comparison_modes: ["previous", "year_over_year"], comparison_dates: ["2026-11-21"] }), expect.any(AbortSignal)));
  expect(screen.getByRole("link", { name: "查看本期退货量日报记录" })).toHaveAttribute("href", expect.stringContaining("report_type=return_report"));
});


it("keeps missing quantities null and a true zero baseline in the native ranking", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => {
    const value = report(q); const first = value.entities[0]!;
    first.periods[value.baseline_period_id!]!.values.units = 0;
    first.periods[value.baseline_period_id!]!.quality.units.value_state = "zero";
    const missing = structuredClone(first); missing.entity_id = "style:20"; missing.style_id = "20"; missing.style_code = "DEMO-20";
    missing.periods[value.current_period_id]!.values.units = null;
    missing.periods[value.current_period_id]!.quality.units.value_state = "missing_report";
    value.entities.push(missing); value.selected_entity_count = 2;
    return Promise.resolve(value);
  });
  show("/products/reports?anchor_date=2026-08-22&style_ids=10&style_ids=20&chart_view=trend");
  await screen.findByRole("img", { name: "本期销量与比较期标记" });
  type RankingProps = { options: { plotOptions?: { bar?: { horizontal?: boolean } } }; series: { data: { y: number | null; goals: { value: number }[] }[] }[] };
  await waitFor(() => {
    const charts = api.charts.mock.calls.map(([props]) => props as RankingProps).filter(props => props.options.plotOptions?.bar?.horizontal);
    const rows = charts.at(-1)?.series[0]?.data;
    expect(rows?.map(row => row.y)).toEqual([0, null]);
    expect(rows?.[0]?.goals[0]?.value).toBe(0);
  });
  expect(screen.queryByRole("table", { name: "经营对象周期对比" })).not.toBeInTheDocument();
  expect(await salesRows()).toHaveTextContent("未知");
  await closeSalesRows();
  expect(api.report).toHaveBeenCalledTimes(1);
});


it("opens unknown chart values even when no observed point can be drawn", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => {
    const value = report(q);
    for (const period of value.periods) period.facts.values.units = null;
    return Promise.resolve(value);
  });
  show();
  await screen.findByRole("heading", { name: "没有可绘制的观测点" });
  fireEvent.click(screen.getByRole("button", { name: "查看图表数值" }));
  expect(screen.getByRole("dialog", { name: "经营周期趋势 · 销量" })).toHaveTextContent("未知（缺报或身份待核）");
});

it("reads quality on demand over the full selection and binds filtered pages separately", async () => {
  const quality = (page = 1) => ({ schema_version: "clsen-sales-report-quality-v1", window: { from_date: "2026-01-01", to_date: "2026-12-31" }, counts: { missing_business_days: 2, missing_return_days: 2, unmapped_skus: 38, excluded_entities: 7, excluded_units: 7, excluded_returns: 7 }, selected_entity_count: 57, site_quality: { unmatched_business_rows: 0, unmatched_return_rows: 0, excluded_business_rows: 0, excluded_return_rows: 0, unresolved_return_rows: 0 }, return_event_completeness: "partial", items: [], page, snapshot: "d".repeat(64), total_items: 49, has_more: page === 1, next_page: page === 1 ? 2 : null });
  api.quality.mockReset().mockImplementation((query: { page: number }) => Promise.resolve(quality(query.page)));
  show(); await screen.findByRole("region", { name: "本期销量" });
  expect(api.quality).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /已结束 · 部分数据/ }));
  const dialog = await screen.findByRole("dialog", { name: "数据质量与排除说明" });
  await within(dialog).findByText(/全部所选 57 个对象/);
  expect(api.quality).toHaveBeenLastCalledWith(expect.objectContaining({ expected_source: "b".repeat(64), quality_filter: "all", page: 1 }), expect.any(AbortSignal));
  fireEvent.click(within(dialog).getByRole("button", { name: "下一页" }));
  await waitFor(() => expect(api.quality).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, expected_snapshot: "d".repeat(64) }), expect.any(AbortSignal)));
  await within(dialog).findByText(/第 2 页/);
  fireEvent.change(within(dialog).getByRole("combobox", { name: "质量明细类型" }), { target: { value: "unmapped" } });
  await waitFor(() => expect(api.quality).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, expected_snapshot: undefined, quality_filter: "unmapped" }), expect.any(AbortSignal)));
});

it.each([409, 401, 503])("keeps quality failures explicit and supports the correct recovery for %s", async status => {
  api.quality.mockReset().mockRejectedValue(new ApiRequestError(status, "quality_error", "failure"));
  show(); await screen.findByRole("region", { name: "本期销量" });
  fireEvent.click(screen.getByRole("button", { name: /已结束 · 部分数据/ }));
  const dialog = await screen.findByRole("dialog", { name: "数据质量与排除说明" });
  await within(dialog).findByText("质量明细未读取");
  if (status === 409) { const before = api.report.mock.calls.length; fireEvent.click(within(dialog).getByRole("button", { name: "刷新当前报告" })); await waitFor(() => expect(api.report).toHaveBeenCalledTimes(before + 1)); }
  else if (status === 401) expect(within(dialog).queryByRole("button", { name: "重新读取质量明细" })).not.toBeInTheDocument();
  else { fireEvent.click(within(dialog).getByRole("button", { name: "重新读取质量明细" })); await waitFor(() => expect(api.quality).toHaveBeenCalledTimes(2)); }
});

function returnRankingReport(query: Partial<ReportQuery>): SalesReport {
  const value = report(query), id = value.current_period_id;
  const seed = value.entities[0]!;
  value.entities = [3, 0, null, 2].map((returns, index) => {
    const entity = structuredClone(seed);
    entity.entity_id = `style:${(index + 1) * 10}`; entity.style_id = String((index + 1) * 10); entity.style_code = `DEMO-${(index + 1) * 10}`;
    entity.periods[id] = structuredClone(value.periods[1]!.facts);
    entity.periods[id].values.returns = returns;
    entity.periods[id].return_reasons = index === 0 ? structuredClone(value.periods[1]!.facts.return_reasons) : [];
    return entity;
  });
  value.selected_entity_count = 4;
  const ranking = { metric: "returns" as const, direction: "desc" as const, entries: [{ entity_id: "style:10", rank: 1 }, { entity_id: "style:40", rank: 2 }], total_eligible: 3, excluded_count: 1, has_more: true, cutoff_tie_count: 0 };
  value.rankings.highest_returns = ranking;
  value.reason_rankings = [{ code: "APPAREL_TOO_SMALL", label: "尺码偏小", ranking: { ...ranking, cutoff_tie_count: 1 } }];
  return value;
}

function completeRanking(query: Partial<ReportQuery>): ReportRanking {
  const value = returnRankingReport(query), id = value.current_period_id;
  return { schema_version: "clsen-sales-report-ranking-v1", site_id: "1", report_source_scope_id: "1", source_reference: value.source_reference!, snapshot: "c".repeat(64), window: value.periods[1]!.window,
    ranking_by: query.ranking_by ?? "returns", reason_code: query.reason_code ?? null, page: query.page ?? 1, page_size: 25, total_items: 3, excluded_count: 1, has_more: false, next_page: null,
    items: value.entities.filter(entity => entity.periods[id]!.values.returns != null).map(entity => ({ entity_id: entity.entity_id, style_id: entity.style_id, style_code: entity.style_code, sku_id: entity.sku_id, standard_color: entity.standard_color, standard_size: entity.standard_size,
      quantity: query.ranking_by === "reason" ? entity.periods[id]!.return_reasons.find(r => r.code === query.reason_code)?.quantity ?? 0 : entity.periods[id]!.values.returns!, total_returns: entity.periods[id]!.values.returns!, is_partial: false, return_reasons: entity.periods[id]!.return_reasons })) };
}

it.each([
  ["销量", "units", "business_report"],
  ["退货", "returns", "return_report"],
] as const)("keeps the %s ranking daily report in the matching fact type and SKU scope", async (label, metric, reportType) => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => Promise.resolve(returnRankingReport(q)));
  api.ranking.mockImplementation((q: Partial<ReportQuery>) => {
    const value = completeRanking(q);
    const item = value.items[0]!;
    item.sku_id = "201"; item.standard_color = "White"; item.standard_size = "XS";
    return Promise.resolve(value);
  });
  show("/products/reports?dimension=sku&chart_view=trend");
  fireEvent.click(await screen.findByRole("button", { name: `查看完整${label}排行` }));
  const dialog = screen.getByRole("dialog", { name: `${label}完整排行` });
  const link = await within(dialog).findByRole("link", { name: "查看 DEMO-10 White / XS 日报" });
  const target = new URL(link.getAttribute("href")!, "http://local");
  expect(target.pathname).toBe("/products/daily");
  expect(target.searchParams.get("report_type") ?? "business_report").toBe(reportType);
  expect(target.searchParams.get("sku_ids")).toBe("201");
  expect(target.searchParams.get("from")).toBe("2026-01-01");
  expect(target.searchParams.get("to")).toBe("2026-12-31");
  expect(api.ranking).toHaveBeenLastCalledWith(expect.objectContaining({ ranking_by: metric }), expect.any(AbortSignal));
});

it("separates return ranking scope, full details and excluded quality without ordinal labels", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => Promise.resolve(returnRankingReport(q)));
  api.quality.mockRejectedValue(new ApiRequestError(503, "quality_error", "failure"));
  show(); const ranking = await screen.findByRole("list", { name: "退货最多排行" });
  expect(within(ranking).getAllByRole("button").map(node => node.getAttribute("aria-label"))).toEqual(["联动 DEMO-10", "联动 DEMO-40"]);
  fireEvent.click(within(ranking).getByRole("button", { name: "联动 DEMO-10" }));
  expect(screen.getByRole("region", { name: "退货分析" })).toHaveTextContent("DEMO-10");
  fireEvent.click(screen.getByRole("button", { name: "查看完整退货排行" }));
  let dialog = await screen.findByRole("dialog", { name: "退货完整排行" });
  await waitFor(() => expect(within(dialog).getAllByRole("row")).toHaveLength(4));
  expect(within(dialog).getByRole("link", { name: "查看 DEMO-40 颜色 / 尺码分析" })).toHaveAttribute("href", expect.stringContaining("/products/40?"));
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(within(ranking).getByRole("button", { name: "联动 DEMO-10" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "退货数量明细" }));
  dialog = screen.getByRole("dialog", { name: "退货数量明细" });
  expect(within(dialog).getAllByRole("row")).toHaveLength(2);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(api.report).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getAllByRole("button", { name: "1 款未参与排行" })[0]!);
  expect(await screen.findByRole("dialog", { name: "数据质量与排除说明" })).toBeVisible();
  expect(api.quality).toHaveBeenCalledTimes(1);
  expect(api.quality).toHaveBeenLastCalledWith(expect.objectContaining({ quality_filter: "excluded" }), expect.any(AbortSignal));
});

it("opens the complete reason ranking including true zero and keeping unknown objects excluded", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => Promise.resolve(returnRankingReport(q)));
  show(); await screen.findByRole("list", { name: "退货理由对象排行" });
  expect(screen.getByText("另有 1 款与末位并列")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "查看尺码偏小完整排行" }));
  const dialog = await screen.findByRole("dialog", { name: "尺码偏小 · 完整排行" });
  await within(dialog).findByRole("table", { name: "完整退货排行" });
  expect(within(dialog).getByRole("columnheader", { name: "该原因（件）" })).toBeVisible();
  const rows = within(dialog).getAllByRole("row").slice(1);
  expect(rows.map(row => within(row).getAllByRole("cell")[0]!.textContent.replace(" *", ""))).toEqual(["2", "0", "0"]);
  expect(api.report).toHaveBeenCalledTimes(1);
});

it("loads complete ranking separately from the homepage subset and uses SKU units", async () => {
  api.report.mockImplementation((q: Partial<ReportQuery>) => { const value = returnRankingReport(q); value.selected_entity_count = 5; return Promise.resolve(value); });
  show("/products/reports?dimension=sku&chart_view=trend");
  await screen.findByRole("list", { name: "退货最多排行" });
  expect(screen.getAllByText("显示 2 / 3 个 SKU")).toHaveLength(2);
  expect(api.ranking).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "查看完整退货排行" }));
  const dialog = screen.getByRole("dialog", { name: "退货完整排行" });
  await within(dialog).findByRole("table", { name: "完整退货排行" });
  await waitFor(() => expect(within(dialog).getAllByRole("row")).toHaveLength(4));
  expect(api.ranking).toHaveBeenLastCalledWith(expect.objectContaining({ expected_source: "b".repeat(64), ranking_by: "returns", dimension: "sku" }), expect.any(AbortSignal));
});
