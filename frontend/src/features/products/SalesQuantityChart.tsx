import { lazy, Suspense } from "react";
import type { ApexOptions } from "apexcharts";
import { Button, Dialog, EmptyState } from "../../design-system";
import { quantity, type QuantityMetric } from "./salesReportPresentation";
import type { SalesReport } from "./salesReportsApi";
import css from "./SalesReports.module.css";

const ApexChart = lazy(() => import("react-apexcharts"));
export type QuantityValuesDialog = { open: boolean; onOpenChange: (open: boolean) => void };
export type QuantitySeries = { key?: string; name: string; data: (number | null)[]; partial: boolean[] };
// Carbon categorical palette. Stable entity IDs preserve colour across sorting.
const categoryColors = ["#0f62fe", "#007d79", "#8a3ffc", "#9f1853", "#8a3800"];
const seriesColor = (key: string) => categoryColors[[...key].reduce((hash, char) => hash * 31 + char.charCodeAt(0) >>> 0, 0) % categoryColors.length]!;
const font = 'Outfit, "Microsoft YaHei", sans-serif';
// ApexCharts renders legend/tooltip formatter strings as HTML; product names remain text.
const chartText = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

/** Card quantities stay readable without a hover target or an SVG label. */
export function QuantityHistory({ periods, metric }: { periods: SalesReport["periods"]; metric: QuantityMetric }) {
  if (!periods.length) return <p className={css.muted}>暂无历史期间</p>;
  const hasPartial = periods.some(period => period.facts.values[metric] != null && period.facts.quality[metric].is_partial);
  const label = metric === "units" ? "销量" : "退货";
  return <div className={css.metricHistory}>
    <p className={css.historyHeading}><span>近{periods.length}期 · 件</span>{hasPartial && <span>* 部分数据</span>}</p>
    <div className={css.historyScroll} role="region" aria-label={`${label}历史期间数量，可横向滚动`} tabIndex={0}>
      <dl className={css.historyValues}>{periods.map(period => {
        const value = period.facts.values[metric];
        const partial = value != null && period.facts.quality[metric].is_partial;
        return <div key={period.window.period_id} title={`${period.window.label} · ${period.window.from_date}～${period.window.to_date} · ${quantity(value)}${partial ? " · 部分数据" : ""}`}>
          <dt>{period.window.label}</dt><dd>{value == null ? "未知" : value.toLocaleString("zh-CN")}{partial && <><sup aria-hidden="true">*</sup><span className={css.srOnly}> · 部分数据</span></>}</dd>
        </div>;
      })}</dl>
    </div>
  </div>;
}

export type SalesRankingRow = { id: string; label: string; value: number | null; baseline: number | null; partial: boolean; baselinePartial: boolean };

/** Apex 4.5 bar-with-markers sample: actual quantities plus one selected baseline. */
export function SalesRankingChart({ rows, baselineLabel, onSelect }: { rows: SalesRankingRow[]; baselineLabel?: string; onSelect: (id: string) => void }) {
  if (!rows.length) return <EmptyState title="暂无可排行的已观察数量" />;
  const max = Math.max(1, ...rows.flatMap(row => [row.value ?? 0, row.baseline ?? 0]));
  const select = (index: number) => { const row = rows[index]; if (row) onSelect(row.id); };
  const options: ApexOptions = {
    chart: { fontFamily: font, toolbar: { show: false }, animations: { enabled: false }, parentHeightOffset: 0, events: {
      dataPointSelection: (_event, _context, item: { dataPointIndex: number }) => select(item.dataPointIndex),
      xAxisLabelClick: (_event, _context, item: { labelIndex: number }) => select(item.labelIndex),
    } },
    colors: ["#0d74ce"], plotOptions: { bar: { horizontal: true, barHeight: "48%", borderRadius: 3, dataLabels: { position: "top" } } },
    dataLabels: { enabled: true, textAnchor: "start", offsetX: 9, style: { colors: ["#475467"], fontSize: "12px", fontWeight: 600 }, formatter: (_value, item: { dataPointIndex: number }) => {
      const row = rows[item.dataPointIndex]; return !row || row.value == null || row.value === 0 ? "" : `${row.value.toLocaleString("zh-CN")}${row.partial ? " *" : ""}`;
    } },
    xaxis: { min: 0, max: Math.ceil(max * 1.22), tickAmount: Math.min(4, Math.ceil(max * 1.22)), labels: { formatter: value => Math.round(Number(value)).toLocaleString("zh-CN"), style: { colors: "#667085", fontSize: "11px" } }, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { labels: { maxWidth: 250, style: { colors: "#475467", fontSize: "12px" }, formatter: value => chartText(String(value)) } },
    grid: { borderColor: "#f2f4f7", padding: { right: 12, left: 4, top: -12, bottom: -8 } },
    tooltip: { x: { formatter: (_value: number, item: { dataPointIndex: number }) => chartText(`${rows[item.dataPointIndex]?.label ?? ""}${rows[item.dataPointIndex]?.partial ? " · 本期部分" : ""}`) }, y: { formatter: (value: number) => quantity(value) } },
    legend: { show: false },
  };
  const series = [{ name: "本期销量", data: rows.map(row => ({ x: `${row.label}${row.value == null ? " · ?" : row.value === 0 ? " · 0" : ""}`, y: row.value,
    goals: row.baseline == null ? [] : [{ name: `${baselineLabel ?? "比较期"}${row.baselinePartial ? " · 部分" : ""}`, value: row.baseline, strokeWidth: 3, strokeHeight: 7, strokeColor: "#8b8d98" }],
  })) }];
  return <div className={css.salesRankViewport} role="region" aria-label="销量排行图，可滚动" tabIndex={0}><div role="img" aria-label="本期销量与比较期标记"><span className={css.srOnly}>{rows.map(row => `${row.label}：本期 ${quantity(row.value)}${row.partial ? " · 部分" : ""}；${baselineLabel ?? "比较期"} ${quantity(row.baseline)}${row.baselinePartial ? " · 部分" : ""}`).join("。")}</span><Suspense fallback={<div className={css.chartLoading}>正在加载图表…</div>}><ApexChart type="bar" options={options} series={series} height={Math.max(130, rows.length * 42 + 32)} /></Suspense></div></div>;
}

/** TailAdmin monthly-sales/statistics-chart options, with real quantities and null gaps. */
export function SalesQuantityChart({ series, labels, metric, mode = "area", onSelectPeriod, valuesDialog }: {
  series: QuantitySeries[]; labels: string[]; metric: QuantityMetric; mode?: "area" | "bar"; onSelectPeriod?: (index: number) => void; valuesDialog?: QuantityValuesDialog;
}) {
  const title = `${mode === "bar" ? "经营周期柱图" : "经营周期趋势"} · ${metric === "units" ? "销量" : "退货量"}`;
  const observed = series.flatMap(item => item.data.filter((n): n is number => n !== null));
  // Only the axis is abbreviated; category keys, tooltips and detail dates stay exact.
  const dailyDates = labels.every(label => /^\d{4}-\d{2}-\d{2}$/.test(label));
  const oneYear = new Set(labels.map(label => label.slice(0, 4))).size === 1;
  // Apex's native grouped category axis keeps calendar months separate from day ticks.
  const months: { key: string; title: string; cols: number; start: string }[] = [];
  if (dailyDates) for (const label of labels) {
    const key = label.slice(0, 7);
    const previous = months.at(-1);
    if (previous?.key === key) previous.cols++;
    else months.push({ key, title: `${oneYear ? "" : `${label.slice(2, 4)}年`}${Number(label.slice(5, 7))}月`, cols: 1, start: label });
  }
  const dayTicks = labels.length <= 31 ? [1, 5, 10, 15, 20, 25, 30] : labels.length <= 124 ? [1, 10, 20] : [];
  const axisLabels = dailyDates ? labels.map(label => {
    const day = Number(label.slice(8));
    const show = labels.length <= 10 || dayTicks.includes(day);
    return show ? String(day) : "";
  }) : labels;
  const ceiling = Math.max(1, ...observed);
  const colors = series.length === 1 ? [metric === "units" ? "#0d74ce" : "#cc4e00"] : series.map(item => seriesColor(item.key ?? item.name));
  // Apex 4.5 hides the normal marker group when an area has no drawable segment.
  // Point annotations keep isolated observations visible without bridging nulls.
  const isolated = mode === "bar" ? [] : series.flatMap((item, seriesIndex) => item.data.flatMap((value, index) => value !== null && item.data[index - 1] == null && item.data[index + 1] == null ? [{ x: labels[index], y: value, seriesIndex, click: () => onSelectPeriod?.(index), marker: { size: 5, fillColor: colors[seriesIndex], strokeColor: "#fff", strokeWidth: 2 } }] : []));
  const options: ApexOptions = {
    colors,
    annotations: { points: isolated, xaxis: months.slice(1).map(month => ({ x: month.start, borderColor: "#e4e7ec", strokeDashArray: 0 })) },
    chart: { fontFamily: font, toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: false }, parentHeightOffset: 0, events: { dataPointSelection: (_event, _context, point: { dataPointIndex: number }) => { if (point.dataPointIndex >= 0) onSelectPeriod?.(point.dataPointIndex); } } },
    stroke: { curve: "straight", width: mode === "bar" ? 0 : 2.5, dashArray: series.map((_, index) => index ? index * 2 : 0) },
    fill: { opacity: mode === "bar" ? 1 : .08 },
    plotOptions: { bar: { columnWidth: series.length > 1 ? "75%" : "38%", borderRadius: 5, borderRadiusApplication: "end", dataLabels: { position: "top", hideOverflowingLabels: true } } },
    dataLabels: { enabled: mode === "bar", offsetY: -18, background: { enabled: false }, style: { fontSize: "12px", fontWeight: 600, colors: ["#475467"] }, formatter: (_value, point: { seriesIndex: number; dataPointIndex: number }) => { const n = series[point.seriesIndex]?.data[point.dataPointIndex]; return n == null ? "" : n.toLocaleString("zh-CN"); } },
    markers: { size: mode === "bar" ? 0 : labels.length > 124 ? 1.5 : 4, showNullDataPoints: false, strokeColors: "#fff", strokeWidth: labels.length > 124 ? 1 : 2, hover: { size: 6 } },
    grid: { borderColor: "#f2f4f7", xaxis: { lines: { show: false } }, yaxis: { lines: { show: true } }, padding: { left: 4, right: 12 } },
    legend: { show: false },
    xaxis: { type: "category", tickPlacement: dailyDates ? "between" : undefined, categories: labels, group: { groups: months.map(({ title, cols }) => ({ title, cols })), style: { colors: "#475467", fontSize: "11px", fontWeight: 600 } }, axisBorder: { show: false }, axisTicks: { show: false }, labels: { formatter: label => axisLabels[labels.indexOf(label)] ?? label, hideOverlappingLabels: true, rotate: 0, trim: false, style: { colors: "#667085", fontSize: "11px" } }, tooltip: { enabled: false } },
    yaxis: { min: 0, max: ceiling + Math.ceil(ceiling * .15), tickAmount: Math.min(4, ceiling + 1), decimalsInFloat: 0, labels: { style: { colors: "#667085", fontSize: "11px" }, formatter: n => Math.round(n).toLocaleString("zh-CN") } },
    tooltip: { shared: !onSelectPeriod, intersect: Boolean(onSelectPeriod), x: { formatter: (value: number, context: { dataPointIndex: number }) => chartText(labels[context.dataPointIndex] ?? String(value)) }, y: { title: { formatter: chartText }, formatter: (n: number, context: { seriesIndex: number; dataPointIndex: number }) => {
      const item = series[context.seriesIndex];
      const value = item?.data[context.dataPointIndex];
      return value == null ? "未知（缺报或身份待核）" : `${n.toLocaleString("zh-CN")} 件${item?.partial[context.dataPointIndex] ? " · 部分数据" : ""}`;
    } } },
    responsive: [{ breakpoint: 500, options: { xaxis: { tickAmount: 3 }, legend: { fontSize: "11px" } } }],
  };
  return <div className={css.chart}>
    {!observed.length ? <EmptyState title="没有可绘制的观测点" description="当前范围缺报或身份待核，未知数量不按零绘制。" /> : <div role="img" aria-label={title} className={css.chartCanvas}>
      <span className={css.srOnly}>{labels.join("、")}。单位件；缺报不补零，孤立点不代表连续趋势。</span>
      <Suspense fallback={<div className={css.chartLoading}>正在加载图表…</div>}><ApexChart type={mode} options={options} series={series.map(({ name, data }) => ({ name, data }))} height={mode === "bar" ? 195 : 265} /></Suspense>
    </div>}
    {series.length > 1 && <ul className={css.quantityLegend} aria-label={`${title}图例`}>{series.map((item, index) => <li key={item.key ?? item.name}><span aria-hidden="true" style={{ backgroundColor: colors[index] }} />{item.name}</li>)}</ul>}
    <span className={css.srOnly}>{series.map(item => `${item.name}：${labels.map((label, index) => `${label} ${quantity(item.data[index])}`).join("；")}`).join("。")}</span>{valuesDialog && <Dialog open={valuesDialog.open} onOpenChange={valuesDialog.onOpenChange} title={title} size="large" contentClassName={css.reportDialog}><div className={`${css.scroll} ${css.audit}`}><table><thead><tr><th>周期</th>{series.map(item => <th key={item.name}>{item.name}</th>)}</tr></thead><tbody>{labels.map((label, index) => <tr key={`${index}:${label}`}><th>{onSelectPeriod ? <Button variant="quiet" onClick={() => { onSelectPeriod(index); valuesDialog.onOpenChange(false); }}>{label}</Button> : label}</th>{series.map(item => <td key={item.name}>{item.data[index] == null ? "未知（缺报或身份待核）" : `${item.data[index].toLocaleString("zh-CN")} 件${item.partial[index] ? " · 部分数据" : ""}`}</td>)}</tr>)}</tbody></table></div></Dialog>}
  </div>;
}

/** ApexCharts' donut shows the composition of observed returns, never a return rate. */
export function QuantityComposition({ rows, total, onSelect, selectedKey, compact = false }: { rows: { key: string; label: string; value: number; share: string | null; colorIndex?: number }[]; total: number; onSelect?: (index: number) => void; selectedKey?: string; compact?: boolean }) {
  const palette = ["#6e56cf", "#007d79", "#0f62fe", "#9f1853", "#8a3800", "#6929c4"];
  const colors = rows.map((row, index) => row.colorIndex === -1 ? "#60646c" : palette[(row.colorIndex ?? index) % palette.length]!);
  const options: ApexOptions = {
    chart: { fontFamily: font, toolbar: { show: false }, animations: { enabled: false }, events: { dataPointSelection: (_event, _context, point: { dataPointIndex: number }) => { if (point.dataPointIndex >= 0) onSelect?.(point.dataPointIndex); } } },
    colors,
    labels: rows.map(row => chartText(row.label)),
    fill: { opacity: rows.map(row => !rows.some(item => item.key === selectedKey) || row.key === selectedKey ? 1 : 0.4) },
    legend: { show: false },
    dataLabels: { enabled: false },
    stroke: { width: 3, colors: ["#fff"] },
    plotOptions: { pie: { expandOnClick: false, donut: { size: "72%", labels: { show: true, name: { show: true, fontSize: "12px", color: "#60646c" }, value: { show: true, fontSize: "25px", color: "#1c2024", formatter: () => `${total.toLocaleString("zh-CN")} 件` }, total: { show: true, showAlways: true, label: "已观察退货", fontSize: "13px", color: "#60646c", formatter: () => `${total.toLocaleString("zh-CN")} 件` } } } } },
    tooltip: { y: { formatter: value => `${value.toLocaleString("zh-CN")} 件` } },
    states: { active: { filter: { type: "none" } } },
  };
  return <div className={css.composition}>
    <div className={css.compositionChart} role="img" aria-label="退货原因占比"><span className={css.srOnly}>{rows.map(row => `${row.label} ${quantity(row.value)}`).join("；")}，占已观察退货，不代表订单最终退货率。</span><Suspense fallback={<div className={css.chartLoading}>正在加载原因构成…</div>}><ApexChart type="donut" options={options} series={rows.map(row => row.value)} height={compact ? 190 : 245} /></Suspense></div>
    <ol className={css.compositionLegend} aria-label="退货原因排行">{rows.map((row, index) => <li key={row.key}><i style={{ background: colors[index] }} />{onSelect ? <button type="button" aria-pressed={selectedKey === row.key} onClick={() => onSelect(index)} aria-label={`选择理由 ${row.label}`}>{row.label}</button> : <span>{row.label}</span>}<strong>{quantity(row.value)}</strong><span>{row.share == null ? "—" : `${(Number(row.share) * 100).toFixed(1)}%`}</span></li>)}</ol>
  </div>;
}

/** TailAdmin monthly-target's -90..90 radial chart, using report coverage, never a sales target. */
export function CoverageGauge({ published, expected }: { published: number; expected: number }) {
  const percent = expected ? published / expected * 100 : 0;
  const options: ApexOptions = {
    colors: ["#465fff"], chart: { fontFamily: font, sparkline: { enabled: true }, animations: { enabled: false } },
    plotOptions: { radialBar: { startAngle: -90, endAngle: 90, hollow: { size: "80%" }, track: { background: "#e4e7ec", strokeWidth: "100%", margin: 5 }, dataLabels: { name: { show: false }, value: { fontSize: "36px", fontWeight: 600, offsetY: -30, color: "#1d2939", formatter: n => `${Number(n).toFixed(1)}%` } } } },
    stroke: { lineCap: "round" }, labels: ["销售日报覆盖"],
  };
  return <div className={css.gauge} role="img" aria-label={`销售日报覆盖 ${published}/${expected} 天，${percent.toFixed(1)}%`}><Suspense fallback={<strong>{percent.toFixed(1)}%</strong>}><ApexChart options={options} series={[percent]} type="radialBar" height={290} /></Suspense></div>;
}
