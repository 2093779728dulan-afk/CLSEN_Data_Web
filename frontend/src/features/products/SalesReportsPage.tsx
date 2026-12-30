import { SalesIconButton, SalesIconLink } from "./SalesIconAction";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Package, Undo2, X, Bot, Check, Columns2, Copy, Eraser, FileDown, FileJson, FileSearch, Files, Link2, RefreshCw, Shirt, SlidersHorizontal, Table2, ChartLine, ChartColumn, Sigma, CalendarDays } from "lucide-react";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { Button, Checkbox, Dialog, FormField, Input, Select, StatusMessage, Table, Tooltip } from "../../design-system";
import { ApiRequestError } from "../../api/client";
import { SalesCenterHeader } from "./SalesCenterHeader";
import { readReport, readReportBrief, type BriefReport, readReportSources, type ReportQuery, type ReportSources, type SalesReport } from "./salesReportsApi";
import { QuantityCard, ReportTrend, ReportPeriodBars, ReportComparisonChart } from "./SalesReportCharts";
import { SalesReportQualityDialog } from "./SalesReportQualityDialog";
import { SalesReportAnalysis } from "./SalesReportAnalysis";
import { SalesCalendar } from "./SalesCalendar";
import { cycles, quantity, shiftPeriod, chartPeriodIds, type QuantityMetric } from "./salesReportPresentation";
import { SalesReportPopover } from "./SalesReportPopover";
import { SalesComparisonPicker } from "./SalesComparisonPicker";
import { SalesObjectPicker } from "./SalesObjectPicker";
import { SalesCurvePicker } from "./SalesSkuChoices";
import type { PickerCache } from "./productAnalyticsApi";
import { useReportEntityTrends } from "./useReportEntityTrends";
import css from "./SalesReports.module.css";

const limitations: Record<string, string> = { quantity_missing: "数量缺失", source_incomplete_or_indeterminate: "来源不完整或完整性未确定", identity_mapping_incomplete: "销售身份映射不完整", elapsed_window_shortened_by_calendar: "日历差异导致天数不等", baseline_zero_ratio_undefined: "基准为零，比例未定义" };

function summaryReport(report: BriefReport) {
  return { ...report, comparison: report.comparisons[0] ?? null,
    periods: report.periods.map(period => ({ window: period.window, coverage: period.coverage,
      facts: { values: period.values, quality: period.quality } })) };
}

export function SalesReportsPage({ today }: { today: string }) {
  const { generation } = useAuthzGeneration();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const raw = params.toString();
  const dayView = params.get("cycle") === "day" || params.get("cycle") === "custom" && Boolean(params.get("from_date") && params.get("from_date") === params.get("to_date"));
  const chartView = params.get("chart_view") ?? (params.getAll("comparison_dates").length ? "comparison" : dayView ? "trend" : "within");
  const query = useMemo<Partial<ReportQuery>>(() => {
    const p = new URLSearchParams(raw);
    const day = p.get("cycle") === "day";
    const cycle = day ? "custom" : p.get("cycle") ?? "week";
    const comparison = p.get("comparison") ?? "previous";
    const spanDays = cycle === "custom" ? (Date.parse(p.get("to_date") ?? "") - Date.parse(p.get("from_date") ?? "")) / 86400000 + 1 : 0;
    return { cycle: Object.hasOwn(cycles, cycle) ? cycle as ReportQuery["cycle"] : "week", anchor_date: day ? p.get("anchor_date") ?? today : cycle === "custom" ? p.get("to_date") ?? p.get("anchor_date") ?? today : p.get("anchor_date") ?? today,
      from_date: day ? p.get("anchor_date") ?? today : cycle === "custom" ? p.get("from_date") ?? undefined : undefined,
      to_date: day ? p.get("anchor_date") ?? today : cycle === "custom" ? p.get("to_date") ?? undefined : undefined,
      comparison_modes: p.getAll("comparison_modes").length ? p.getAll("comparison_modes").filter((m): m is "previous" | "year_over_year" => m === "previous" || m === "year_over_year") : undefined,
      comparison_dates: p.getAll("comparison_dates").length ? p.getAll("comparison_dates") : undefined,
      as_of: p.get("as_of") ?? today, comparison: ["previous", "year_over_year", "none"].includes(comparison) ? comparison as ReportQuery["comparison"] : "previous",
      trend_periods: Math.max(1, Math.min(12, Number(p.get("trend_periods")) || 6)),
      return_basis: p.get("return_basis") === "report_date" ? "report_date" : "event_date",
      trend_basis: p.get("trend_basis") === "calendar" ? "calendar" : "same_elapsed",
      dimension: p.get("dimension") === "sku" ? "sku" : "style", entity_trend: Boolean(p.getAll("style_ids").length || p.getAll("sku_ids").length),
      entity_periods: p.getAll("style_ids").length || p.getAll("sku_ids").length ? "all" : "comparison",
      style_ids: p.getAll("style_ids").length ? p.getAll("style_ids") : undefined,
      sku_ids: p.getAll("sku_ids").length ? p.getAll("sku_ids") : undefined,
      breakdown: chartView === "within" ? (["day", "week", "month", "quarter"].includes(p.get("breakdown") ?? "") ? p.get("breakdown") as NonNullable<ReportQuery["breakdown"]> : cycle === "quarter" || cycle === "year" || spanDays > 93 ? "month" : spanDays > 31 ? "week" : "day") : undefined,
      ranking_limit: 5, include_reason_rankings: true, include_return_sales_ratio: true, include_inactive: p.get("include_inactive") === "true" };
  }, [raw, today, chartView]);
  const isDay = query.cycle === "custom" && Boolean(query.from_date && query.from_date === query.to_date);
  const cycleLabel = isDay ? "日报" : cycles[query.cycle!];
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([generation, query, retry]);
  const currentKey = useRef(key); currentKey.current = key;
  const [loaded, setLoaded] = useState<{ key: string; value: SalesReport }>();
  const [overview, setOverview] = useState<{ key: string; value: BriefReport }>();
  const lastReport = useRef<{ logical: string; value: SalesReport }>(undefined);
  const logicalKey = JSON.stringify([generation, { ...query, breakdown: undefined }, retry]);
  const [error, setError] = useState<{ key: string; message: string }>();
  const setChartView = (view: string) => update({ chart_view: view });
  const [preview, setPreview] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(params.has("quality"));
  const [sources, setSources] = useState<{ key: string; value: ReportSources }>();
  const [sourceError, setSourceError] = useState<{ key: string; message: string }>();
  const [sourceBusy, setSourceBusy] = useState(false);
  const metric: QuantityMetric = params.get("metric") === "returns" ? "returns" : "units";
  const [chartValuesKey, setChartValuesKey] = useState<string>();
  const activeChartKey = JSON.stringify([key, metric, chartView]);
  const chartValuesDialog = { open: chartValuesKey === activeChartKey, onOpenChange: (open: boolean) => setChartValuesKey(open ? activeChartKey : undefined) };
  useEffect(() => {
    const controller = new AbortController();
    const [, selection] = JSON.parse(key) as [number, Partial<ReportQuery>];
    const previous = lastReport.current;
    if (previous?.logical === logicalKey && (!selection.breakdown || selection.breakdown === previous.value.query.breakdown)) {
      setLoaded({ key, value: previous.value }); setError(undefined);
      return () => controller.abort();
    }
    void (async () => {
      const brief = await readReportBrief({ ...selection, sections: ["summary", "comparisons"] }, controller.signal);
      if (controller.signal.aborted) return;
      setOverview({ key, value: brief }); setError(undefined);
      const value = await readReport({ ...selection, expected_source: brief.source_reference }, controller.signal);
      if (!controller.signal.aborted) {
        lastReport.current = { logical: logicalKey, value };
        setLoaded({ key, value }); setError(undefined);
      }
    })().catch((reason: unknown) => { if (!controller.signal.aborted) {
      if (reason instanceof ApiRequestError && [401, 403, 409].includes(reason.status)) setOverview(undefined);
      setError({ key, message: reason instanceof ApiRequestError && reason.code === "analytics_response_too_large" ? selection.breakdown ? "细分结果较大，请改按周或月查看，或减少款式 / SKU。" : "比较结果较大，请减少同时选择的款式或 SKU，或分批比较。" : reason instanceof Error ? reason.message : "报告读取失败" });
    } });
    return () => controller.abort();
  }, [key, logicalKey]);
  const reusableReport = lastReport.current?.logical === logicalKey && (!query.breakdown || query.breakdown === lastReport.current.value.query.breakdown) ? lastReport.current.value : undefined;
  const value = error?.key === key ? undefined : loaded?.key === key ? loaded.value : reusableReport;
  const base = value ?? (overview?.key === key ? summaryReport(overview.value) : undefined);
  const pickerCache = useMemo<PickerCache>(() => ({ scope: JSON.stringify([generation, base?.source_reference, retry]), styles: new Map(), skus: new Map() }), [generation, base?.source_reference, retry]);
  useEffect(() => () => {
    for (const cache of [pickerCache.styles, pickerCache.skus]) {
      for (const entry of cache.values()) entry.controller.abort();
      cache.clear();
    }
  }, [pickerCache]);
  const current = base?.periods.find(p => p.window.period_id === base.current_period_id);
  const comparisons = base?.comparisons?.length ? base.comparisons : base?.comparison ? [base.comparison] : [];
  const baselinePeriods = comparisons.flatMap(item => {
    const period = base?.periods.find(p => p.window.period_id === item.baseline_period_id);
    return period ? [{ period, comparison: item }] : [];
  });
  const [panel, setPanel] = useState<"settings" | "picker" | "comparison" | "period" | null>(null);
  const selectedStyles = query.style_ids ?? [];
  const selectedSkus = query.sku_ids ?? [];
  function update(change: Record<string, string | string[] | undefined>) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      for (const [name, setting] of Object.entries(change)) {
        next.delete(name);
        for (const item of Array.isArray(setting) ? setting : setting == null ? [] : [setting]) next.append(name, item);
      }
      return next;
    });
  }
  async function sourcePage(page: number) {
    if (!value || sourceBusy) return;
    const actor = key;
    setSourceBusy(true);
    try {
      const result = await readReportSources({ ...value.query, as_of: value.as_of, view: "sources", page, expected_snapshot: value.snapshot });
      if (currentKey.current === actor) { setSources({ key: actor, value: result }); setSourceError(undefined); }
    } catch (reason) { if (currentKey.current === actor) setSourceError({ key: actor, message: reason instanceof Error ? reason.message : "来源读取失败" }); }
    finally { setSourceBusy(false); }
  }
  const dataSources = sources?.key === key ? sources.value : undefined;
  const [lineSelection, setLineSelection] = useState<{ key: string; ids: string[] }>();
  const [curvePickerKey, setCurvePickerKey] = useState<string>();
  const wholeStyleSku = selectedStyles.length === 1 && !selectedSkus.length && query.dimension === "sku";
  const chartIds = lineSelection?.key === key ? lineSelection.ids : !wholeStyleSku && (selectedStyles.length || selectedSkus.length) ? value?.entities.slice(0, 5).map(e => e.entity_id) ?? [] : [];
  const chartPeriods = chartView === "within" ? value?.breakdown_period_ids ?? [] : chartView === "comparison"
    ? [value?.current_period_id, ...comparisons.map(item => item.baseline_period_id)].filter((id): id is string => Boolean(id))
    : value ? chartPeriodIds(value) : [];
  const entityTrends = useReportEntityTrends(value, key, chartIds, chartPeriods);
  const chartReport = entityTrends.value ?? value;
  function drill(id: string) {
    const entity = value?.entities.find(e => e.entity_id === id);
    if (!entity) return;
    update(entity.sku_id ? { sku_ids: [entity.sku_id], style_ids: undefined, dimension: "sku", focus_style: entity.style_id }
      : { style_ids: [entity.style_id], sku_ids: undefined, dimension: "sku", focus_style: entity.style_id });
  }
  const clear = () => update({ style_ids: undefined, sku_ids: undefined, dimension: "style", focus_style: undefined });
  const reportUrl = `${location.pathname}${location.search}`;
  const dailyParams = new URLSearchParams({ from: current?.window.from_date ?? "", to: current?.window.to_date ?? "", return_basis: query.return_basis ?? "event_date", fact_basis: "current" });
  for (const id of selectedStyles) dailyParams.append("style_ids", id);
  for (const id of selectedSkus) dailyParams.append("sku_ids", id);
  const dailyUrl = current ? `/products/daily?${dailyParams}` : undefined;
  const [periodId, setPeriodId] = useState<string>();
  const selectedPeriod = value?.periods.find(p => p.window.period_id === periodId);
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentSections, setAgentSections] = useState<NonNullable<ReportQuery["sections"]>>(["summary"]);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentLoaded, setAgentLoaded] = useState<{ key: string; value: BriefReport }>();
  const [agentError, setAgentError] = useState<{ key: string; text: string }>();
  const [copyStatus, setCopyStatus] = useState("");
  const [recent, setRecent] = useState<{ generation: number; items: { id: string; label: string; styles: string[]; skus: string[]; dimension: "style" | "sku"; inactive: boolean }[] }>();
  useEffect(() => {
    if (!value || !(query.style_ids?.length || query.sku_ids?.length)) return;
    const id = JSON.stringify([query.style_ids, query.sku_ids, query.dimension, query.include_inactive]);
    const labels = query.sku_ids?.length
      ? value.entities.map(entity => `${entity.style_code} · ${entity.standard_color} / ${entity.standard_size}`)
      : [...new Set(value.entities.map(entity => entity.style_code))].map(code => `${code}${query.dimension === "sku" ? " · 全部SKU" : ""}`);
    const total = query.sku_ids?.length || query.style_ids?.length || 0;
    const label = (labels.slice(0, 2).join("、") || "已选范围") + (total > 2 ? ` 等${total}${query.sku_ids?.length ? "个SKU" : "款"}` : "");
    const item = { id, label, styles: query.style_ids ?? [], skus: query.sku_ids ?? [], dimension: query.dimension ?? "style", inactive: Boolean(query.include_inactive) };
    setRecent(previous => ({ generation, items: [item, ...(previous?.generation === generation ? previous.items.filter(old => old.id !== id) : [])].slice(0, 4) }));
  }, [value, generation, query]);
  async function loadAgent() {
    if (!value?.source_reference || agentBusy) return;
    const actor = key;
    setAgentBusy(true); setAgentError(undefined); setAgentLoaded(undefined); setCopyStatus("");
    try {
      const result = await readReportBrief({ ...value.query, as_of: value.as_of, sections: agentSections, expected_source: value.source_reference });
      if (currentKey.current === actor) setAgentLoaded({ key: actor, value: result });
    } catch (reason) { if (currentKey.current === actor) setAgentError({ key: actor, text: reason instanceof ApiRequestError && reason.code === "analytics_revision_conflict" ? "来源已变化，请刷新当前报告后重新读取。" : "精简报告读取失败，请重试。" }); }
    finally { setAgentBusy(false); }
  }
  const agentResult = agentLoaded?.key === key ? agentLoaded.value : undefined;
  const reference = value ? { tool: "get_sales_report_brief", arguments: { ...value.query, as_of: value.as_of, view: "brief", sections: agentSections, expected_source: value.source_reference }, site: { site_id: value.site_id, report_source_scope_id: value.report_source_scope_id }, note: "须使用有权访问此站点的账号；引用校验当前来源，不是历史发布快照。" } : undefined;
  async function copy(value: unknown) {
    try { await navigator.clipboard.writeText(JSON.stringify(value, null, 2)); setCopyStatus("已复制"); }
    catch { setCopyStatus("自动复制不可用，请选中下方文本手动复制。"); }
  }
  function dailyTarget(from: string, to: string, entity?: SalesReport["entities"][number]) {
    const next = new URLSearchParams(dailyParams); next.set("from", from); next.set("to", to);
    if (entity) { next.delete("style_ids"); next.delete("sku_ids"); next.set(entity.sku_id ? "sku_ids" : "style_ids", entity.sku_id ?? entity.style_id); }
    return `/products/daily?${next}`;
  }
  function selectRange(from: string, to: string) {
    update({ cycle: from === to ? "day" : "custom", from_date: from === to ? undefined : from, to_date: from === to ? undefined : to, anchor_date: to, comparison_dates: undefined, trend_basis: "calendar" });
  }
  const requestedDays = query.cycle === "custom" ? (Date.parse(query.to_date ?? "") - Date.parse(query.from_date ?? "")) / 86400000 + 1 : 1;
  const customDays = Number.isFinite(requestedDays) && requestedDays > 0 ? requestedDays : 1;
  function movePeriod(direction: number) {
    if (query.cycle === "custom") selectRange(shiftPeriod(query.from_date!, "custom", direction, customDays), shiftPeriod(query.to_date!, "custom", direction, customDays));
    else update({ anchor_date: shiftPeriod(query.anchor_date!, query.cycle, direction) });
  }
  const nextAnchor = shiftPeriod(query.anchor_date!, query.cycle, 1, customDays);
  const cutoff = query.as_of && query.as_of < today ? query.as_of : today;
  const reportControls = <div className={css.controls} aria-label="报告期间选择">
      <div className={css.segmented} role="group" aria-label="报告周期"><button type="button" aria-pressed={isDay} aria-label="日报" title="日报" onClick={() => selectRange(query.anchor_date!, query.anchor_date!)}>日</button>{Object.entries(cycles).filter(([id]) => id !== "custom").map(([id, label]) => <button type="button" key={id} aria-pressed={query.cycle === id} aria-label={label} title={label} onClick={() => update({ cycle: id, from_date: undefined, to_date: undefined, comparison_dates: undefined })}>{label.slice(0, 1)}</button>)}</div>
      <div className={css.periodPicker}><SalesIconButton label="上一期" icon={<ChevronLeft />} onClick={() => movePeriod(-1)} /><SalesReportPopover label="选择报告期间" open={panel === "period"} onOpenChange={open => setPanel(open ? "period" : null)} trigger={<Button className={css.periodTrigger}>{isDay ? query.anchor_date : current?.window.label ?? query.anchor_date} · {cycleLabel}</Button>}><h2>选择报告期间</h2>{(query.cycle !== "custom" || isDay) && <div className={css.row}><Button onClick={() => { if (isDay) selectRange(cutoff, cutoff); else update({ anchor_date: cutoff }); setPanel(null); }}>本期</Button><Button onClick={() => { if (isDay) { const date = shiftPeriod(cutoff, "custom", -1); selectRange(date, date); } else update({ anchor_date: shiftPeriod(cutoff, query.cycle, -1) }); setPanel(null); }}>上期</Button><Button disabled={!value?.provenance.latest_business_report_date && !value?.provenance.latest_return_report_date} onClick={() => { const latest = [value?.provenance.latest_business_report_date, value?.provenance.latest_return_report_date].filter((date): date is string => Boolean(date)).sort().at(-1); if (latest) { if (isDay) selectRange(latest, latest); else update({ anchor_date: latest }); } setPanel(null); }}>最近有报期</Button><Button onClick={() => { update({ cycle: "week", from_date: undefined, to_date: undefined, anchor_date: cutoff, trend_periods: "12", comparison_dates: undefined }); setPanel(null); }}>最近12周</Button></div>}{(query.cycle !== "custom" || isDay) && <form className={css.row} onSubmit={e => { e.preventDefault(); const date = new FormData(e.currentTarget).get("anchor"); if (typeof date === "string") { if (isDay) selectRange(date, date); else update({ anchor_date: date }); } setPanel(null); }}><FormField label={isDay ? "报告日期" : "期间内任一日期"}><Input name="anchor" type="date" required max={cutoff} defaultValue={query.anchor_date} /></FormField><SalesIconButton label="选择期间" icon={<Check />} type="submit" /></form>}<form className={css.row} aria-label="自定义日期范围" onSubmit={e => { e.preventDefault(); const form = new FormData(e.currentTarget); const from = form.get("range_from") as string; const to = form.get("range_to") as string; const input = e.currentTarget.elements.namedItem("range_to") as HTMLInputElement; const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1; input.setCustomValidity(days < 1 || days > 366 ? "请选择1至366天的连续日期" : ""); if (!input.reportValidity()) return; selectRange(from, to); setPanel(null); }}><FormField label="自选开始日期"><Input name="range_from" type="date" required max={cutoff} defaultValue={query.from_date ?? current?.window.from_date ?? query.anchor_date} /></FormField><FormField label="自选结束日期"><Input name="range_to" type="date" required max={cutoff} defaultValue={query.to_date ?? current?.window.to_date ?? query.anchor_date} onChange={e => e.currentTarget.setCustomValidity("")} /></FormField><SalesIconButton label="应用自选范围" icon={<Check />} type="submit" /></form></SalesReportPopover><SalesIconButton label="下一期" icon={<ChevronRight />} disabled={nextAnchor > cutoff} onClick={() => movePeriod(1)} /></div>
      <SalesReportPopover label="比较期间" open={panel === "comparison"} onOpenChange={open => setPanel(open ? "comparison" : null)} trigger={<SalesIconButton icon={<Columns2 />} label={`比较期间 · ${(query.comparison_modes?.length ?? (query.comparison === "none" ? 0 : 1)) + (query.comparison_dates?.length ?? 0)} 项`} count={(query.comparison_modes?.length ?? (query.comparison === "none" ? 0 : 1)) + (query.comparison_dates?.length ?? 0)} />}><SalesComparisonPicker query={query} periods={value?.periods} today={today} onClose={() => setPanel(null)} onApply={(modes, dates) => { update({ comparison: modes[0] ?? "none", comparison_modes: modes.length ? modes : undefined, comparison_dates: dates.length ? dates : undefined, chart_view: modes.length || dates.length ? "comparison" : "trend" }); setPanel(null); }} /></SalesReportPopover>
      <SalesIconButton label="选择款式 / SKU" icon={<Shirt />} onClick={() => setPanel("picker")} />
      <Dialog open={panel === "picker"} onOpenChange={open => { if (!open) setPanel(null); }} title="选择款式与SKU" closeLabel="关闭选择款式与SKU" size="large" contentClassName={css.objectPickerDialog}>{recent?.generation === generation && recent.items.length > 0 && <div className={css.recentChoices}><span>最近选择</span>{recent.items.map(item => <Button key={item.id} variant="quiet" onClick={() => { update({ style_ids: item.styles.length ? item.styles : undefined, sku_ids: item.skus.length ? item.skus : undefined, dimension: item.dimension, include_inactive: String(item.inactive) }); setPanel(null); }}>{item.label}</Button>)}</div>}<SalesObjectPicker embedded key={generation} cache={pickerCache} scopeId={base?.report_source_scope_id} catalogVersion={base?.provenance.catalog_version_id} query={query} entities={value?.entities} onClose={() => setPanel(null)} onApply={selection => { update({ style_ids: selection.style_ids, sku_ids: selection.sku_ids, dimension: selection.dimension, include_inactive: String(selection.include_inactive), focus_style: undefined }); setPanel(null); }} /></Dialog>
      <SalesReportPopover label="更多设置" open={panel === "settings"} onOpenChange={open => setPanel(open ? "settings" : null)} trigger={<SalesIconButton label="更多设置" icon={<SlidersHorizontal />} className={css.settingsTrigger} />}><h2>更多设置</h2><form className={css.row} key={`${query.as_of}:${query.trend_periods}:${query.return_basis}:${query.dimension}`} onSubmit={e => { e.preventDefault(); const form = new FormData(e.currentTarget); update(Object.fromEntries([...form].map(([k, v]) => [k, typeof v === "string" ? v : ""]))); setPanel(null); }}>
        <FormField label="统计截止日"><Input name="as_of" type="date" required max={today} defaultValue={query.as_of ?? today} /></FormField><FormField label="趋势周期数"><Input name="trend_periods" type="number" min={1} max={12} required defaultValue={query.trend_periods} /></FormField>
        <FormField label="退货日期口径"><Select name="return_basis" defaultValue={query.return_basis}><option value="event_date">退货事件日期</option><option value="report_date">报表日期</option></Select></FormField><FormField label="排行粒度"><Select name="dimension" defaultValue={query.dimension}><option value="style">款式</option><option value="sku">具体SKU</option></Select></FormField><SalesIconButton label="应用设置" icon={<Check />} type="submit" />
      </form></SalesReportPopover>
    </div>;
  const summaryTrend = value?.trend_period_ids.flatMap(id => {
    const period = value.periods.find(item => item.window.period_id === id);
    return period && (query.cycle === "custom" || query.trend_basis !== "calendar" || period.window.is_full_calendar_period) ? [period] : [];
  }) ?? [];
  const grainControl = <span className={`${css.segmented} ${css.grainPicker}`} role="group" aria-label="区间内粒度">{Object.entries({ day: "日", week: "周", month: "月", quarter: "季" }).map(([grain, label]) => <button key={grain} type="button" aria-label={`按${label}细分`} aria-pressed={(query.breakdown ?? "day") === grain} onClick={() => update({ breakdown: grain })}>{label}</button>)}</span>;
  return <main id="main-content" className={css.page}>
    <SalesCenterHeader title="经营数据核对" dailyUrl={dailyUrl} actions={<SalesIconButton label="给 Agent 的报告" icon={<Bot />} disabled={!value?.source_reference} onClick={() => { setAgentOpen(true); setCopyStatus(""); }} />} />
    <SalesCalendar key={generation} enabled={Boolean(value)} refreshKey={retry} query={query} report={value} reportUrl={reportUrl} controls={reportControls} onSelectDate={date => query.cycle === "custom" ? selectRange(date, date) : update({ anchor_date: date })} onSelectRange={selectRange} onRefreshReport={() => setRetry(n => n + 1)} />
    {(selectedStyles.length > 0 || selectedSkus.length > 0) && <div className={css.selection}><SalesIconButton label="清空对象" icon={<Eraser />} variant="quiet" onClick={clear} /><span>当前范围：</span>{(selectedSkus.length ? selectedSkus : selectedStyles).map(id => { const entity = value?.entities.find(e => selectedSkus.length ? e.sku_id === id : e.style_id === id); const label = entity ? `${entity.style_code}${selectedSkus.length ? ` · ${entity.standard_color} / ${entity.standard_size}` : query.dimension === "sku" ? " · 全部SKU" : ""}` : `${selectedSkus.length ? "SKU" : "款式"} ${id}`; return <Button key={id} variant="quiet" icon={<X size={12} />} aria-label={`移除 ${label}`} onClick={() => { const rest = (selectedSkus.length ? selectedSkus : selectedStyles).filter(item => item !== id); update({ [selectedSkus.length ? "sku_ids" : "style_ids"]: rest.length ? rest : undefined }); }}>{label}</Button>; })}</div>}

    {error?.key === key && <StatusMessage kind="danger" title={base ? "图表与排行读取失败" : "报告读取失败"}>{error.message} {query.breakdown && grainControl}<SalesIconButton label="重新读取报告" icon={<RefreshCw />} onClick={() => setRetry(n => n + 1)} /></StatusMessage>}{!base && error?.key !== key && <section className={`${css.card} ${css.loading}`} role="status">正在读取周期报告…</section>}
    {base && current && <>
      <div className={css.reportContext}><strong>{isDay ? current.window.from_date : current.window.label} · {cycleLabel}</strong><span>{current.window.from_date} ～ {current.window.to_date}</span><Button disabled={!value} variant="quiet" onClick={() => setQualityOpen(true)} className={css.badge}>{current.window.is_open ? "进行中" : "已结束"}{current.facts.quality.units.is_partial || current.facts.quality.returns.is_partial ? " · 部分数据" : ""}</Button></div>
      <div className={css.summaryRow}><QuantityCard trend={summaryTrend} baselineValue={baselinePeriods[0]?.period.facts.values.units} metric="units" comparisonLabel={baselinePeriods[0]?.period.window.label} detailTo={dailyUrl} reportUrl={reportUrl} label="本期销量" value={current.facts.values.units} partial={current.facts.quality.units.is_partial} comparison={base.comparison?.units} icon={<Package />} /><QuantityCard trend={summaryTrend} baselineValue={baselinePeriods[0]?.period.facts.values.returns} metric="returns" comparisonLabel={baselinePeriods[0]?.period.window.label} detailTo={`${dailyUrl}&report_type=return_report`} reportUrl={reportUrl} label="本期退货量" value={current.facts.values.returns} partial={current.facts.quality.returns.is_partial} comparison={base.comparison?.returns} icon={<Undo2 />} />
        <section className={`${css.card} ${css.compactCoverage}`} aria-label="日报覆盖摘要"><div className={css.coverageHeading}><h2>日报覆盖</h2><SalesIconButton label="查看来源" disabled={!value} icon={<FileSearch />} variant="quiet" onClick={() => { setPreview(false); setAuditOpen(true); }} /></div>{([['business_report', '销售', 'units'], ['return_report', '退货', 'returns']] as const).map(([type, label, kind]) => { const coverage = current.coverage[type]!; return <div key={type} className={css.coverageMetricRow} data-metric={kind}><Tooltip content={`${label}日报 · ${coverage.published_days}/${coverage.expected_days}天`}><span tabIndex={0} aria-label={`${label}日报`}>{kind === "units" ? <Package size={16} /> : <Undo2 size={16} />}</span></Tooltip><progress aria-label={`${label}日报覆盖`} value={coverage.published_days} max={coverage.expected_days} /><strong>{coverage.published_days}/{coverage.expected_days}</strong></div>; })}<Tooltip content={`销售来源至 ${base.provenance.latest_business_report_date ?? "未发布"}；退货来源至 ${base.provenance.latest_return_report_date ?? "未发布"}；查询截止 ${base.as_of}`}><span className={css.coverageFreshness} tabIndex={0}>销售资料至 {base.provenance.latest_business_report_date ?? "未发布"} · 退货至 {base.provenance.latest_return_report_date ?? "未发布"}<br />查询截止 {base.as_of}</span></Tooltip></section>
      </div>
    </>}
    {base && !value && error?.key !== key && <section className={`${css.card} ${css.loading}`} role="status">正在读取图表与排行…</section>}
    {value && current && <>
      <section className={`${css.card} ${css.chartCard}`} aria-label="期间数量比较"><div className={css.sectionHeading}><div><h2>{chartView === "comparison" ? "多期间对比" : chartView === "quantity" ? "周期数量" : chartView === "within" ? "区间内走势" : selectedStyles.length || selectedSkus.length ? "款式与 SKU 趋势" : "经营数量趋势"}</h2><p className={css.muted}>{chartView === "comparison" ? `${comparisons.length + 1} 个期间` : chartView === "within" ? `${current.window.from_date} ～ ${current.window.to_date}` : `近 ${query.trend_periods} 期`}</p></div><div className={css.chartControls}>{query.cycle !== "custom" && (chartView === "trend" || chartView === "quantity") && <div className={css.segmented} role="group" aria-label="趋势口径"><button type="button" aria-pressed={query.trend_basis === "same_elapsed"} onClick={() => update({ trend_basis: "same_elapsed" })}>同进度</button><button type="button" aria-pressed={query.trend_basis === "calendar"} onClick={() => update({ trend_basis: "calendar" })}>完整周期</button></div>}{chartView === "within" && grainControl}<div className={css.segmented} role="group" aria-label="趋势展示"><SalesIconButton label="区间内走势" icon={<CalendarDays />} type="button" aria-pressed={chartView === "within"} onClick={() => setChartView("within")} /><SalesIconButton label="走势" icon={<ChartLine />} type="button" aria-pressed={chartView === "trend"} onClick={() => setChartView("trend")} /><SalesIconButton label="周期数量" icon={<ChartColumn />} type="button" aria-pressed={chartView === "quantity"} onClick={() => setChartView("quantity")} /><SalesIconButton label="期间对比" icon={<Columns2 />} type="button" disabled={!comparisons.length} aria-pressed={chartView === "comparison"} onClick={() => setChartView("comparison")} /></div><div className={css.segmented} role="group" aria-label="趋势指标"><SalesIconButton label="销量" icon={<Package />} type="button" aria-pressed={metric === "units"} onClick={() => update({ metric: "units" })} /><SalesIconButton label="退货量" icon={<Undo2 />} type="button" aria-pressed={metric === "returns"} onClick={() => update({ metric: "returns" })} /></div>{chartView !== "comparison" && <SalesIconButton label={chartView === "quantity" ? "期间明细" : "查看图表数值"} icon={<Table2 />} variant="quiet" disabled={entityTrends.loading || Boolean(entityTrends.error) || !(chartView === "within" ? value.breakdown_period_ids?.length : chartPeriodIds(value).length)} onClick={() => setChartValuesKey(activeChartKey)} />}</div></div>
        {(selectedStyles.length > 0 || selectedSkus.length > 0 || chartIds.length > 0) && <div className={css.curvePicker}><p aria-label="图表显示范围">报告范围：{value.selected_entity_count}个{query.dimension === "sku" ? "SKU" : "款式"} · 图中：{chartIds.length ? `${chartIds.length}条${query.dimension === "sku" ? "SKU" : "款式"}曲线` : "范围合计"}</p><SalesIconButton label="范围合计" icon={<Sigma />} variant="quiet" aria-pressed={!chartIds.length} onClick={() => setLineSelection({ key, ids: [] })} /><Button variant="secondary" onClick={() => setCurvePickerKey(key)}>选择图中曲线（{chartIds.length}/5）</Button>{value.entities.filter(entity => chartIds.includes(entity.entity_id)).map(entity => <Button key={entity.entity_id} variant="quiet" icon={<X size={12} />} aria-label={`移除曲线 ${entity.label}`} onClick={() => setLineSelection({ key, ids: chartIds.filter(id => id !== entity.entity_id) })}>{entity.style_code}{entity.sku_id ? ` · ${entity.standard_color} / ${entity.standard_size}` : ""}</Button>)}</div>}
        {entityTrends.error ? <StatusMessage kind="danger" title="对象走势未读取">{entityTrends.error.message}{entityTrends.error.retryable ? <Button onClick={entityTrends.retry}>重新读取走势</Button> : <Button onClick={() => setRetry(n => n + 1)}>刷新报告</Button>}</StatusMessage> : entityTrends.loading ? <p role="status">正在读取所选对象走势…</p> : chartView === "within" ? <ReportTrend valuesDialog={chartValuesDialog} value={chartReport!} metric={metric} entityIds={chartIds} periodIds={value.breakdown_period_ids ?? []} onSelectPeriod={setPeriodId} /> : chartView === "trend" ? <ReportTrend valuesDialog={chartValuesDialog} value={chartReport!} metric={metric} entityIds={chartIds} onSelectPeriod={setPeriodId} /> : chartView === "quantity" ? <ReportPeriodBars valuesDialog={chartValuesDialog} value={chartReport!} metric={metric} entityIds={chartIds} onSelectPeriod={setPeriodId} /> : <ReportComparisonChart value={chartReport!} metric={metric} entityIds={chartIds} />}
      </section>
      {curvePickerKey === key && <SalesCurvePicker key={`curves:${key}`} report={value} selected={chartIds} close={() => setCurvePickerKey(undefined)} apply={ids => setLineSelection({ key, ids })} />}
      <SalesReportQualityDialog key={`quality:${key}:${params.get("quality") ?? "all"}`} value={value} open={qualityOpen || params.has("quality")} initialFilter={(["missing", "unmapped", "excluded"].includes(params.get("quality") ?? "") ? params.get("quality") : "all") as "all" | "missing" | "unmapped" | "excluded"} onClose={() => { setQualityOpen(false); update({ quality: undefined }); }} onRefresh={() => setRetry(n => n + 1)} reportUrl={reportUrl} />
      <SalesReportAnalysis key={key} onRefresh={() => setRetry(n => n + 1)} onExcluded={() => update({ quality: "excluded" })} onQuality={() => setQualityOpen(true)} value={value} reportUrl={reportUrl} dailyUrl={dailyUrl!} onDrill={drill} onHighlight={(id, metric) => { setLineSelection({ key, ids: id ? [id] : [] }); if (metric) update({ metric }); }} />
      <Dialog open={Boolean(selectedPeriod)} onOpenChange={open => { if (!open) setPeriodId(undefined); }} title={`${selectedPeriod?.window.label ?? ""} · 期间明细`} size="large">{selectedPeriod && <div className={css.audit}><strong>{selectedPeriod.window.from_date} ～ {selectedPeriod.window.to_date}</strong>{chartIds.length ? chartReport!.entities.filter(entity => chartIds.includes(entity.entity_id)).map(entity => {
        const facts = entity.periods[selectedPeriod.window.period_id];
        return <div key={entity.entity_id}><strong>{entity.style_code}{entity.sku_id ? ` · ${entity.standard_color} / ${entity.standard_size}` : ""}</strong><p>销量 {quantity(facts?.values.units)} · 退货 {quantity(facts?.values.returns)}</p>{facts && <span>销售覆盖 {facts.quality.units.observed_days}/{facts.quality.units.expected_days} 天；退货覆盖 {facts.quality.returns.observed_days}/{facts.quality.returns.expected_days} 天</span>}<SalesIconLink label={`查看 ${entity.style_code} 该期间日报`} icon={<Table2 />} state={{ reportUrl }} to={dailyTarget(selectedPeriod.window.from_date, selectedPeriod.window.to_date, entity)} /></div>;
      }) : <><span>销量 {quantity(selectedPeriod.facts.values.units)} · 退货 {quantity(selectedPeriod.facts.values.returns)}</span><span>{selectedPeriod.window.is_open ? "进行中 · " : ""}销售覆盖 {selectedPeriod.coverage.business_report!.published_days}/{selectedPeriod.coverage.business_report!.expected_days} 天；退货覆盖 {selectedPeriod.coverage.return_report!.published_days}/{selectedPeriod.coverage.return_report!.expected_days} 天</span><SalesIconLink label="查看该期间日报" icon={<Table2 />} state={{ reportUrl }} to={dailyTarget(selectedPeriod.window.from_date, selectedPeriod.window.to_date)} /></>}</div>}</Dialog>
      <Dialog open={agentOpen} onOpenChange={setAgentOpen} title="给 Agent 的报告" size="large"><div className={css.audit}><p>默认仅汇总。来源引用用于同条件核对，数据更新后会拒绝旧引用；不代表历史发布快照。</p><div className={css.row}>{(["summary", "comparisons", "trend", "rankings", "reasons", "entities"] as const).map(section => <Checkbox key={section} checked={agentSections.includes(section)} disabled={section === "summary" || agentBusy} label={{ summary: "本期汇总", comparisons: "期间比较", trend: "趋势", rankings: "排行", reasons: "退货原因", entities: "对象明细" }[section]} onChange={e => { setAgentLoaded(undefined); setAgentSections(previous => e.target.checked ? [...previous, section] : previous.filter(item => item !== section)); }} />)}</div><div className={css.row}><SalesIconButton icon={<FileDown />} label={agentBusy ? "正在读取…" : "读取精简报告"} loading={agentBusy} disabled={!value.source_reference} onClick={() => void loadAgent()} /><SalesIconButton label="复制查询与引用" icon={<Link2 />} onClick={() => void copy(reference)} />{agentResult && <SalesIconButton label="复制报告" icon={<Copy />} onClick={() => void copy(agentResult)} />}</div><span role="status">{copyStatus === "已复制" ? <Check size={18} aria-label="已复制" role="img" /> : copyStatus}</span>{agentError?.key === key && <StatusMessage kind="danger" title="精简报告读取失败">{agentError.text}<SalesIconButton label="刷新当前报告" icon={<RefreshCw />} onClick={() => setRetry(n => n + 1)} /></StatusMessage>}<FormField label={agentResult ? "精简报告" : "查询与来源引用"}><textarea className={css.reportText} readOnly rows={12} value={JSON.stringify(agentResult ?? reference, null, 2)} onFocus={e => e.currentTarget.select()} /></FormField></div></Dialog>
      <section className={`${css.card} ${css.auditEntry}`}><div><h2>数据核对</h2><span className={css.muted}>覆盖、来源与 Agent 读取结果</span></div><div className={css.row}><SalesIconButton label="查看来源与覆盖" icon={<FileSearch />} variant="quiet" onClick={() => { setPreview(false); setAuditOpen(true); }} /><SalesIconButton label="准备 Agent 报告" icon={<Bot />} variant="quiet" onClick={() => { setAgentOpen(true); setCopyStatus(""); }} /></div></section>
      <Dialog open={auditOpen} onOpenChange={setAuditOpen} title="期间覆盖与来源核对" size="large" contentClassName={css.reportDialog}><div className={css.audit}><p>站点 {value.site_code} · {value.reporting_timezone} · 查询一致时点 {value.provenance.consistent_as_of} · 目录v{value.provenance.catalog_version} · 去重快照{value.provenance.return_dedup_snapshot_id}</p><p>站点未匹配：销售{value.site_quality.unmatched_business_rows}行、退货{value.site_quality.unmatched_return_rows}行；待核退货{value.site_quality.unresolved_return_rows}行，不猜归某款。退货事件完整性：{current.facts.quality.returns.source_completeness}。</p>
        <div className={css.scroll}><Table aria-label="报告期间覆盖"><thead><tr><th>期间</th><th>实际起止</th><th>销量</th><th>退货</th><th>销售覆盖</th><th>退货覆盖</th></tr></thead><tbody>{value.periods.map(p => <tr key={p.window.period_id}><th>{p.window.label}{p.window.period_id === value.current_period_id ? "（本期）" : p.window.period_id === value.baseline_period_id ? "（基准）" : ""}{p.window.is_open ? " · 进行中" : ""}</th><td>{p.window.from_date}～{p.window.to_date}</td><td>{quantity(p.facts.values.units)}</td><td>{quantity(p.facts.values.returns)}</td><td>{p.coverage.business_report!.published_days}/{p.coverage.business_report!.expected_days}</td><td>{p.coverage.return_report!.published_days}/{p.coverage.return_report!.expected_days}</td></tr>)}</tbody></Table></div>
        <div className={css.row}><SalesIconButton label="查看完整报告 JSON" icon={<FileJson />} onClick={() => setPreview(!preview)} aria-expanded={preview} /><SalesIconButton label="核对发布来源" icon={<Files />} disabled={sourceBusy} onClick={() => void sourcePage(1)} /><SalesIconLink label="知识库身份核对" icon={<Link2 />} to="/products/identities" state={{ reportUrl, dailyUrl, analysisReturnUrl: reportUrl }} /></div>{preview && <pre className={css.preview} tabIndex={0}>{JSON.stringify(value, null, 2)}</pre>}{sourceError?.key === key && <StatusMessage kind="danger" title="来源读取失败">{sourceError.message}</StatusMessage>}
        {dataSources && <><ul>{dataSources.items.map(item => <li key={`${item.report_type}:${item.report_date}`}>{item.report_date} · {item.report_type === "business_report" ? "销售" : "退货"} · 版本{item.published_version_id}</li>)}</ul><div className={css.row}><span>第{dataSources.page}页 / {dataSources.total_items}条</span>{dataSources.page > 1 && <SalesIconButton label="上一页来源" icon={<ChevronLeft />} disabled={sourceBusy} onClick={() => void sourcePage(dataSources.page - 1)} />}{dataSources.has_more && <SalesIconButton label="下一页来源" icon={<ChevronRight />} disabled={sourceBusy} onClick={() => void sourcePage(dataSources.next_page!)} />}</div></>}
        {baselinePeriods.map(({ period, comparison }) => <div key={period.window.period_id}><strong>{period.window.label} · 比较口径</strong><p>销量：{comparison.units.limitations.map(code => limitations[code] ?? code).join("；") || "可比"}；退货：{comparison.returns.limitations.map(code => limitations[code] ?? code).join("；") || "可比"}。{comparison.alignment === "same_elapsed_days" ? "按已过天数对齐。" : comparison.alignment === "custom_equal_days" ? "按自选范围比较。" : "完整日历期间。"}</p></div>)}<p>退货可能来自以前订单，不代表同期订单最终退货率或实物回库。</p><p>页面与外部 Agent 使用同一服务端报告；总计、趋势、对象和排行是不同视角，不重复相加。知识库版本独立。统计截止日不是历史发布快照。</p>
      </div></Dialog>
    </>}
  </main>;
}
