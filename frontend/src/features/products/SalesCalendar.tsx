import { SalesIconButton, SalesIconLink } from "./SalesIconAction";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CalendarDays, CalendarCheck, Contrast, Info, Package, RefreshCw, Ruler, Scan, Table2, Undo2 } from "lucide-react";
import { drag, type D3DragEvent } from "d3-drag";
import { select as selectElement } from "d3-selection";
import { ApiRequestError } from "../../api/client";
import { Dialog, Select, StatusMessage, Tooltip } from "../../design-system";
import { readReportCalendar, type ReportCalendar, type ReportQuery, type SalesReport } from "./salesReportsApi";
import { calendarCell, calendarColorScale, type CalendarColorMode, type CalendarView } from "./salesCalendarPresentation";
import { quantity } from "./salesReportPresentation";
import css from "./SalesReports.module.css";

const HeatMap = lazy(() => import("@uiw/react-heat-map"));
const views: Record<CalendarView, string> = { units: "销量", returns: "退货", business_coverage: "销售日报", return_coverage: "退货日报" };
const localDate = (date: string) => new Date(`${date}T12:00:00`);
const dateKey = (date: string) => date.replaceAll("/", "-").split("-").map((part, index) => index ? part.padStart(2, "0") : part).join("-");
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

/** The existing year-calendar API and uiw geometry stay independent of the selected report period. */
export function SalesCalendar({ query, report, reportUrl, controls, onSelectDate, onSelectRange, onRefreshReport, enabled = true, refreshKey = 0 }: {
  query: Partial<ReportQuery>; report?: SalesReport; reportUrl: string; controls: ReactNode;
  onSelectDate: (date: string) => void; onSelectRange: (from: string, to: string) => void; onRefreshReport: () => void;
  enabled?: boolean; refreshKey?: number;
}) {
  const anchorYear = query.anchor_date!.slice(0, 4);
  const yearKey = `${query.cycle}:${query.from_date}:${query.to_date}:${anchorYear}`;
  const [yearChoice, setYearChoice] = useState<{ key: string; year: string }>();
  const year = yearChoice?.key === yearKey ? yearChoice.year : anchorYear;
  const [colorMode, setColorMode] = useState<CalendarColorMode>("distribution");
  const [brushEnabled, setBrushEnabled] = useState(true);
  const [draft, setDraft] = useState<{ key: string; from: string; to: string }>();
  const plot = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(0);
  const callbacks = useRef({ onSelectRange }); callbacks.current = { onSelectRange };

  const [view, setView] = useState<CalendarView>("units");
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; value: ReportCalendar }>();
  const [error, setError] = useState<{ key: string; message: string; versionChanged: boolean }>();
  const [legendOpen, setLegendOpen] = useState(false);
  const [selected, setSelected] = useState<{ key: string; date: string }>();
  const annualQuery: Partial<ReportQuery> = {
    cycle: "year", anchor_date: `${year}-01-01`, as_of: query.as_of,
    comparison: "none", trend_periods: 1, trend_basis: "calendar", entity_trend: false,
    return_basis: query.return_basis, dimension: query.dimension,
    style_ids: query.style_ids, sku_ids: query.sku_ids, include_inactive: query.include_inactive,
  };
  const requestKey = JSON.stringify([annualQuery, retry, report?.source_reference, refreshKey]);
  useEffect(() => {
    if (!enabled || loaded?.key === requestKey) return;
    const controller = new AbortController();
    const [selection] = JSON.parse(requestKey) as [Partial<ReportQuery>];
    void readReportCalendar(selection, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setLoaded({ key: requestKey, value: result }); setError(undefined); } })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          const versionChanged = reason instanceof ApiRequestError && reason.status === 409;
          setError({ key: requestKey, message: versionChanged ? "来源已变化，请重新读取。" : "每日分布读取失败，请重试。", versionChanged });
        }
      });
    return () => controller.abort();
  }, [requestKey, enabled, loaded?.key]);
  const calendar = loaded?.key === requestKey && error?.key !== requestKey ? loaded.value : undefined;
  const failure = error?.key === requestKey ? error : undefined;
  const days = calendar?.days ?? [];
  const byDate = new Map(days.map(day => [day.date, day]));
  const day = selected?.key === requestKey ? byDate.get(selected.date) : undefined;
  const window = report?.periods.find(p => p.window.period_id === report.current_period_id)?.window;
  const selectionFrom = draft?.key === requestKey ? draft.from : window?.from_date;
  const selectionTo = draft?.key === requestKey ? draft.to : window?.calendar_to_date;
  const isSelected = (date: string) => !!selectionFrom && !!selectionTo && date >= selectionFrom && date <= selectionTo;
  const metric = view === "units" || view === "business_coverage" ? "units" : "returns";
  const coverage = view === "business_coverage" || view === "return_coverage";
  const scale = useMemo(() => calendarColorScale(calendar?.days.map(item => item.values[metric]) ?? [], metric, colorMode), [calendar, metric, colorMode]);
  const start = localDate(`${year}-01-01`);
  const yearEnd = `${year}-12-31`;
  // Include adjacent boundary days so a week across New Year can be outlined in full.
  const end = localDate(addDays(yearEnd, 6 - localDate(yearEnd).getDay()));
  const columns = Math.ceil(((end.valueOf() - start.valueOf()) / 86400000 + 1 + start.getDay()) / 7);
  const rectSize = canvasWidth ? Math.max(10, Math.min(26, Math.floor((canvasWidth - 10) / columns) - 3)) : 14;
  const space = 3;
  const width = 10 + columns * (rectSize + space);
  const legend = coverage ? [{ color: "#218358", label: "已发布" }, { color: "#fff8c5", label: "缺报" }, { color: "#ffffff", label: "未到截止日 / 年外" }] : [{ color: "#f0f0f3", label: "0 件" }, { color: "#fff8c5", label: "未知 / 缺报" }, { color: "#ffffff", label: "未到截止日 / 年外" }];
  useEffect(() => {
    const host = plot.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setCanvasWidth(Math.floor(host.clientWidth - 8)));
    observer.observe(host);
    return () => observer.disconnect();
  }, [calendar]);
  useEffect(() => {
    const host = plot.current;
    if (!host || !calendar || !brushEnabled) return;
    let active: { from: string; to: string; x: number; y: number; moved: boolean; cancelled: boolean } | undefined;
    let alive = true;
    const dateAt = (event: MouseEvent) => {
      const rect = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-calendar-date]");
      if (!rect || !host.contains(rect)) return undefined;
      const raw = rect.getAttribute("data-calendar-date")!;
      const clipped = raw < calendar.window.from_date ? calendar.window.from_date : raw > calendar.window.to_date ? calendar.window.to_date : raw;
      return clipped;
    };
    const gesture = drag<HTMLDivElement, unknown>().clickDistance(3)
      .filter(event => { const mouse = event as MouseEvent; return !mouse.button && !mouse.ctrlKey && !mouse.shiftKey && !!dateAt(mouse); })
      .on("start", (event: D3DragEvent<HTMLDivElement, unknown, unknown>) => {
        const mouse = event.sourceEvent as MouseEvent;
        const from = dateAt(mouse);
        if (from) active = { from, to: from, x: mouse.clientX, y: mouse.clientY, moved: false, cancelled: false };
      })
      .on("drag", (event: D3DragEvent<HTMLDivElement, unknown, unknown>) => {
        if (!alive || !active || active.cancelled) return;
        const mouse = event.sourceEvent as MouseEvent;
        active.moved ||= Math.hypot(mouse.clientX - active.x, mouse.clientY - active.y) > 3;
        active.to = dateAt(mouse) ?? active.to;
        if (active.moved) {
          const dates = [active.from, active.to].sort();
          setDraft(previous => previous?.key === requestKey && previous.from === dates[0] && previous.to === dates[1] ? previous : { key: requestKey, from: dates[0]!, to: dates[1]! });
        }
      })
      .on("end", () => {
        if (!alive || !active) return;
        const finished = active; active = undefined; setDraft(undefined);
        if (finished.moved && !finished.cancelled) {
          const dates = [finished.from, finished.to].sort();
          setSelected(undefined); callbacks.current.onSelectRange(dates[0]!, dates[1]!);
        }
      });
    const cancel = (event: KeyboardEvent) => { if (event.key === "Escape" && active) { active.cancelled = true; setDraft(undefined); } };
    selectElement(host).call(gesture);
    document.addEventListener("keydown", cancel);
    return () => { alive = false; selectElement(host).on(".drag", null); document.removeEventListener("keydown", cancel); };
  }, [calendar, requestKey, brushEnabled]);
  const target = day ? `/products/daily?${new URLSearchParams([["from", day.date], ["to", day.date], ["return_basis", query.return_basis ?? "event_date"], ...(query.style_ids ?? []).map(id => ["style_ids", id]), ...(query.sku_ids ?? []).map(id => ["sku_ids", id])])}` : undefined;
  function select(date: string, extend = false) {
    if (extend) {
      const first = selected?.key === requestKey ? selected.date : query.from_date ?? query.anchor_date!;
      const dates = (query.cycle === "custom" && query.from_date && query.to_date ? [query.from_date, query.to_date, date] : [first, date]).sort();
      onSelectRange(dates[0]!, dates.at(-1)!);
    } else { setSelected({ key: requestKey, date }); onSelectDate(date); }
  }
  return <section className={`${css.card} ${css.calendarCard}`} aria-label="每日分布与日报覆盖">
    {controls}
    <div className={css.calendarHeading}><div className={css.inlineHeading}><CalendarDays size={18} /><h2>{year} 年每日分布</h2>{query.cycle === "custom" && query.from_date && query.to_date && query.from_date.slice(0, 4) !== query.to_date.slice(0, 4) && <Select aria-label="日历年份" value={year} onChange={e => setYearChoice({ key: yearKey, year: e.target.value })}>{[query.from_date.slice(0, 4), query.to_date.slice(0, 4)].map(value => <option value={value} key={value}>{value}</option>)}</Select>}</div><div className={css.calendarTools}><SalesIconButton label="框选日期" icon={<Scan />} aria-pressed={brushEnabled} onClick={() => setBrushEnabled(value => !value)} /><div className={css.segmented} role="group" aria-label="颜色模式"><SalesIconButton label="按分布着色" icon={<Contrast />} aria-pressed={colorMode === "distribution"} onClick={() => setColorMode("distribution")} disabled={coverage} /><SalesIconButton label="按件数着色" icon={<Ruler />} aria-pressed={colorMode === "quantity"} onClick={() => setColorMode("quantity")} disabled={coverage} /></div><div className={css.segmented} role="group" aria-label="日历指标">{Object.entries(views).map(([id, label]) => <SalesIconButton key={id} label={label} className={id.endsWith("coverage") ? css.coverageAction : undefined} icon={id === "units" ? <Package /> : id === "returns" ? <Undo2 /> : <span className={css.metricIconPair}>{id === "business_coverage" ? <Package /> : <Undo2 />}<CalendarCheck /></span>} aria-pressed={view === id} onClick={() => setView(id as CalendarView)} />)}</div></div></div>
    {failure ? <StatusMessage kind="danger" title="日历读取失败">{failure.message}<SalesIconButton label="重试日历" icon={<RefreshCw />} onClick={() => { setRetry(n => n + 1); if (failure.versionChanged) onRefreshReport(); }} /></StatusMessage> : !calendar ? <p role="status">{enabled ? "正在读取全年分布…" : "正在准备全年分布…"}</p> : <>
      <div ref={plot} className={`${css.heatmapScroll} ${brushEnabled ? css.calendarBrushActive : ""}`} data-brushing={draft?.key === requestKey}><Suspense fallback={<p role="status">正在加载日历…</p>}><HeatMap startDate={start} endDate={end} width={width} height={rectSize * 7 + space * 6 + 30} rectSize={rectSize} space={space} legendCellSize={0} weekLabels={false} monthLabels={Array.from({ length: 12 }, (_, index) => `${index + 1}月`)} value={days.map(item => ({ date: item.date.replaceAll("-", "/"), count: item.values[metric] ?? 0 }))}
        rectRender={(props, value) => {
          const date = dateKey(value.date);
          const item = byDate.get(date);
          const cell = calendarCell(item, view, scale);
          const chosen = isSelected(date);
          const label = `${date} · ${views[view]} · ${cell.status}${chosen ? " · 已选期间" : ""}`;
          const x = Number(props.x) - space / 2;
          const y = Number(props.y) - space / 2;
          const side = rectSize + space;
          // Only draw perimeter edges; quantity colours remain visible inside the selection.
          const outline = chosen ? [
            !isSelected(addDays(date, -7)) ? `M${x},${y}v${side}` : "",
            !isSelected(addDays(date, 7)) ? `M${x + side},${y}v${side}` : "",
            value.row === 0 || !isSelected(addDays(date, -1)) ? `M${x},${y}h${side}` : "",
            value.row === 6 || !isSelected(addDays(date, 1)) ? `M${x},${y + side}h${side}` : "",
          ].filter(Boolean).join(" ") : "";
          return <g key={date}><Tooltip content={label}><rect {...props} rx={3} fill={cell.color} stroke={cell.partial && !coverage ? "#b7791f" : item ? "#d0d7de" : "#e5e7eb"} strokeDasharray={cell.partial && !coverage ? "2 2" : undefined} role={item ? "button" : "img"} tabIndex={item ? 0 : undefined} aria-label={label} aria-pressed={item ? chosen : undefined} data-calendar-date={date} data-selected={chosen} data-state={item ? cell.status : "outside"} onClick={event => { if (item) select(date, event.shiftKey); }} onKeyDown={e => { if (item && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(date, e.shiftKey); } }} /></Tooltip>{outline && <path data-selection-outline={date} d={outline} fill="none" stroke="var(--calendar-selection-color)" strokeWidth={2} pointerEvents="none" />}</g>;
        }} /></Suspense></div>
      <div className={css.calendarFooter}><span className={css.calendarRange}><i />{selectionFrom && selectionTo ? `${selectionFrom} ～ ${selectionTo} · ${(Date.parse(selectionTo) - Date.parse(selectionFrom)) / 86400000 + 1}天${draft?.key === requestKey ? " · 预览" : window?.is_open ? " · 进行中" : ""}` : "正在切换期间…"}</span><span className={css.muted}>{query.style_ids?.length ? `${query.style_ids.length} 款合计` : query.sku_ids?.length ? `${query.sku_ids.length} 个 SKU 合计` : "全站合计"}</span><div className={css.calendarLegend} aria-label="日历色阶">{!coverage && scale.max > 0 && <Tooltip content={`${colorMode === "distribution" ? "按当前分布" : "按实际件数"} · ${scale.min}～${scale.max}件`}><span tabIndex={0} role="img" aria-label="连续数量色阶" className={css.calendarGradient} style={{ background: scale.min === scale.max ? scale.color(scale.min) : `linear-gradient(to right, ${scale.palette.join(",")})` }} /></Tooltip>}{legend.map(item => <Tooltip key={item.label} content={item.label}><span className={css.legendSwatch} role="img" tabIndex={0} aria-label={item.label} style={{ background: item.color }} /></Tooltip>)}<SalesIconButton label="图例" icon={<Info />} variant="quiet" onClick={() => setLegendOpen(true)} /></div></div>
      {day && <div className={css.calendarReadout} role="region" aria-label="所选日期明细"><strong>{day.date}</strong><span>销量 {quantity(day.values.units)}{!day.business_published ? " · 缺报" : ""}</span><span>退货 {quantity(day.values.returns)}{!day.return_published ? " · 缺报" : ""}</span>{day.quality.units.is_partial || day.quality.returns.is_partial ? <span className={css.muted}>部分数据</span> : null}<SalesIconLink label="查看当日日报" icon={<Table2 />} to={target!} state={{ reportUrl }} /></div>}
    </>}
    <Dialog open={legendOpen} onOpenChange={setLegendOpen} title="日历图例" contentClassName={css.reportDialog}><div className={css.audit}>{!coverage && scale.max > 0 && <><p>{colorMode === "distribution" ? "颜色按当前年份和所选对象的数量分布自适应，不代表固定件数。" : "颜色按当前最小至最大件数连续变化。"}零值和缺报不参加颜色计算。</p><div className={css.colorStops}>{scale.stops.map((stop, index) => <span key={index}><i style={{ background: stop.color }} />{stop.value}件</span>)}</div></>}{legend.map(item => <div className={css.legendItem} key={item.label}><i style={{ background: item.color }} />{item.label}</div>)}<p>每格一天，外框是所选期间；虚线是部分数据。拖动或Shift+点击可选连续日期，Esc取消。缺报不等于零，年外和截止日后的日期不计入数量。</p></div></Dialog>
  </section>;
}
