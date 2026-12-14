import { Button, Dialog, EmptyState, LinkButton, Table, Tooltip } from "../../design-system";
import { useState, type ReactNode } from "react";
import type { components } from "../../api/generated";
import type { SalesReport } from "./salesReportsApi";
import { quantity, chartPeriodIds, returnRatioHint, returnRatioLabel, type QuantityMetric } from "./salesReportPresentation";
import { QuantityComposition, SalesQuantityChart, type QuantitySeries, type QuantityValuesDialog, QuantityHistory } from "./SalesQuantityChart";
import { reasonCategory, reasonCategoryTotals } from "./returnReasonCategories";
import css from "./SalesReports.module.css";

// TailAdmin ecommerce/metrics/metric-card.tsx: icon tile, title/value and change badge.
export function QuantityCard({ label, value, icon, comparison, partial, comparisonLabel, metric = "units", detailTo, reportUrl, baselineValue, trend = [] }: {
  label: string; value: number | null; icon: ReactNode; partial: boolean;
  comparison?: components["schemas"]["MetricComparison"] | null;
  comparisonLabel?: string; metric?: QuantityMetric; detailTo?: string; reportUrl?: string;
  baselineValue?: number | null; trend?: SalesReport["periods"];
}) {
  return <section className={`${css.card} ${css.metricCard}`} aria-label={label} data-metric={metric}>
    <div className={css.metricHeading}><span className={css.iconTile} aria-hidden="true">{icon}</span><h2>{label}</h2>{partial && <span className={css.badge}>部分</span>}{comparison?.comparable && comparison.change_ratio != null && <span className={css.metricChange}>{Number(comparison.change_ratio) >= 0 ? "+" : ""}{(Number(comparison.change_ratio) * 100).toFixed(1)}%</span>}</div>
    <div className={css.metricBottom}><strong>{detailTo ? <LinkButton variant="quiet" className={css.quantityLink} to={detailTo} state={{ reportUrl }} aria-label={`查看${label}日报记录`}>{quantity(value)}</LinkButton> : quantity(value)}</strong></div>
    <QuantityHistory metric={metric} periods={trend} />
    <div className={css.metricFoot}><span>{comparisonLabel ?? "比较未开启"}{comparisonLabel && <b>{quantity(baselineValue)}</b>}</span><strong>{comparison ? comparison.comparable ? quantity(comparison.observed_difference) : "不可比" : "—"}</strong></div>
  </section>;
}

export function QuantityBars({ rows, label, onSelect, tone = "units", actionLabel = "查看", selectedId }: {
  rows: { id: string; label: string; value: number | null; note?: string; ratio?: components["schemas"]["ReportReturnSalesRatio"] | null }[];
  label: string; onSelect?: (id: string) => void; tone?: "units" | "returns" | "reason";
  actionLabel?: string; selectedId?: string;
}) {
  const max = Math.max(0, ...rows.map(row => row.value ?? 0));
  return <ol className={css.bars} aria-label={label} data-tone={tone}>{rows.map(row => {
    const body = <><span className={css.barHeading}><span>{row.label}</span><span className={css.barNumbers}><strong>{quantity(row.value)}</strong>{row.ratio !== undefined && <Tooltip content={returnRatioHint(row.ratio)}><span tabIndex={0} className={css.barRatio} aria-label={`同期退销比 ${returnRatioLabel(row.ratio)}`}>{returnRatioLabel(row.ratio)}{row.ratio?.value != null && row.ratio.is_partial ? "*" : ""}</span></Tooltip>}</span></span>
      <span className={css.barTrack} aria-hidden="true"><span style={{ width: `${max && row.value != null ? row.value / max * 100 : 0}%` }} /></span>
      {row.note && <small>{row.note}</small>}</>;
    return <li key={row.id}>{onSelect ? <button type="button" onClick={() => onSelect(row.id)} aria-pressed={selectedId === row.id} aria-label={`${actionLabel} ${row.label}${actionLabel === "查看" ? " 趋势" : ""}`}>{body}</button> : <div>{body}</div>}</li>;
  })}{!rows.length && <li className={css.empty}>暂无可排行的已观察数量</li>}</ol>;
}

/** Zero-heavy rankings are easier to read as ordered quantities than empty bars. */
export function QuantityRankingList({ rows, label, onSelect, tone = "units" }: {
  rows: { id: string; label: string; value: number | null }[];
  label: string; onSelect: (id: string) => void; tone?: QuantityMetric;
}) {
  return <ol className={css.rankList} aria-label={label} data-tone={tone}>{rows.map(row => <li key={row.id}><button type="button" onClick={() => onSelect(row.id)} aria-label={`查看 ${row.label} 趋势`}><span>{row.label}</span><strong>{quantity(row.value)}</strong></button></li>)}{!rows.length && <li className={css.empty}>暂无可排行的已观察数量</li>}</ol>;
}

export function ReportReturnReasons({ value, facts = value.periods.find(period => period.window.period_id === value.current_period_id)!.facts, onSelectReason, selectedCode, compact = false, scopeLabel = "当前报告范围" }: {
  value: SalesReport; facts?: SalesReport["periods"][number]["facts"]; onSelectReason?: (code: string | null) => void; selectedCode?: string | null; compact?: boolean; scopeLabel?: string;
}) {
  const [businessView, setBusinessView] = useState(false);
  const [panel, setPanel] = useState<"all" | "other">();
  const order = (a: { quantity: number; code: string | null }, b: { quantity: number; code: string | null }) => b.quantity - a.quantity || JSON.stringify(a.code).localeCompare(JSON.stringify(b.code));
  const paletteKeys = [...value.periods.find(period => period.window.period_id === value.current_period_id)!.facts.return_reasons].sort(order).map(reason => reason.code);
  const rows = [...facts.return_reasons].sort(order).map(reason => ({ kind: "reason" as const, key: JSON.stringify(reason.code), code: reason.code, label: reason.label, value: reason.quantity, share: reason.share_of_observed_returns, colorIndex: paletteKeys.indexOf(reason.code) }));
  const remaining = rows.length > 6 ? rows.slice(5) : [];
  const otherQuantity = remaining.reduce((sum, row) => sum + row.value, 0);
  const displayRows = remaining.length ? [...rows.slice(0, 5), { kind: "other" as const, key: "display-other", label: `其他 ${remaining.length} 类`, value: otherQuantity, share: facts.values.returns ? String(otherQuantity / facts.values.returns) : null, colorIndex: -1 }] : rows;
  const selectedInOther = selectedCode !== undefined && remaining.some(row => row.code === selectedCode);
  const selected = rows.find(row => row.code === selectedCode);
  const panelRows = panel === "other" ? remaining : rows;
  if (facts.values.returns == null || !rows.length || facts.values.returns === 0) return <p className={css.empty}>{facts.values.returns === 0 ? "已观察退货 0 件" : "暂无已观察退货原因"}</p>;
  return <>
    <QuantityComposition compact={compact} rows={displayRows} total={facts.values.returns} selectedKey={selectedInOther ? "display-other" : JSON.stringify(selectedCode)} onSelect={index => {
      const row = displayRows[index]!;
      if (row.kind === "other") setPanel("other");
      else onSelectReason?.(row.code);
    }} />
    <div className={css.reasonActions}><Button variant="quiet" onClick={() => setPanel("all")}>全部原因 · {rows.length} 类</Button>{selectedInOther && <span className={css.muted}>已选：{selected!.label}</span>}</div>
    <Dialog open={panel !== undefined} onOpenChange={open => { if (!open) setPanel(undefined); }} title="退货原因明细" size="large" contentClassName={css.reportDialog}>
      <div className={css.audit}><p>{scopeLabel} · 已观察退货 {quantity(facts.values.returns)} · 共 {rows.length} 类</p>
        {remaining.length > 0 && <div className={css.row}><Button variant={panel === "all" ? "primary" : "quiet"} onClick={() => setPanel("all")}>全部原因</Button><Button variant={panel === "other" ? "primary" : "quiet"} onClick={() => setPanel("other")}>剩余 {remaining.length} 类</Button></div>}
        <div className={css.row}><Button variant={!businessView ? "primary" : "quiet"} onClick={() => setBusinessView(false)}>原始原因</Button><Button variant={businessView ? "primary" : "quiet"} onClick={() => setBusinessView(true)}>业务分类</Button></div>
        {businessView && <><p className={css.muted}>仅作阅读分组，不判定责任；未说明、未知代码及商品调换归待核对。以下汇总对应当前{panel === "other" ? "剩余原因" : "全部原因"}。</p><Table aria-label="原因业务分类汇总"><thead><tr><th>业务分类</th><th>件数</th></tr></thead><tbody>{reasonCategoryTotals(panelRows.map(row => ({ code: row.code, quantity: row.value }))).map(([label, total]) => <tr key={label}><th>{label}</th><td>{total}</td></tr>)}</tbody></Table></>}
        <div className={`${css.reasonTableScroll} ${businessView ? css.businessReasonTable : ""}`}><Table aria-label="全部退货原因"><thead><tr><th>退货原因</th>{businessView && <th>业务分类</th>}<th>原始代码</th><th>件数</th><th>占已观察退货</th>{onSelectReason && <th>查看</th>}</tr></thead><tbody>{panelRows.map(row => <tr key={row.key} aria-selected={row.code === selectedCode}><th>{row.label}</th>{businessView && <td>{reasonCategory(row.code)}</td>}<td>{row.code ?? "未说明"}</td><td>{quantity(row.value)}</td><td>{row.share == null ? "—" : `${(Number(row.share) * 100).toFixed(1)}%`}</td>{onSelectReason && <td><Button variant="quiet" aria-label={`联动 ${row.label}`} onClick={() => { onSelectReason(row.code); setPanel(undefined); }}>联动</Button></td>}</tr>)}</tbody></Table></div>
      </div>
    </Dialog>
  </>;
}

export function ReportTrend({ value, metric, entityIds, onSelectPeriod, periodIds, valuesDialog }: { value: SalesReport; metric: QuantityMetric; entityIds: string[]; onSelectPeriod?: (id: string) => void; periodIds?: string[]; valuesDialog?: QuantityValuesDialog }) {
  const trendIds = periodIds ?? chartPeriodIds(value);
  if (!trendIds.length) return <EmptyState title="尚无已结束的趋势期间" description="可切换同进度，或增加趋势周期数。" />;
  const periodMap = new Map(value.periods.map(p => [p.window.period_id, p]));
  const entities = value.entities.filter(e => entityIds.includes(e.entity_id));
  const selected = entities.length ? entities.map(entity => ({ key: entity.entity_id, label: `${entity.style_code}${entity.sku_id ? ` · ${entity.standard_color} / ${entity.standard_size}` : ""}`, facts: (id: string) => entity.periods[id] }))
    : [{ key: "total", label: "所选范围合计", facts: (id: string) => periodMap.get(id)?.facts }];
  const series: QuantitySeries[] = selected.map(item => ({ name: item.label, key: item.key,
    data: trendIds.map(id => item.facts(id)?.values[metric] ?? null),
    partial: trendIds.map(id => item.facts(id)?.quality[metric].is_partial ?? true),
  }));
  return <SalesQuantityChart valuesDialog={valuesDialog} series={series} labels={trendIds.map(id => chartPeriodLabel(periodMap.get(id)!, value.query.cycle === "custom"))} metric={metric} onSelectPeriod={onSelectPeriod ? index => onSelectPeriod(trendIds[index]!) : undefined} />;
}

export function ReportPeriodBars({ value, metric, entityIds = [], onSelectPeriod, valuesDialog }: { value: SalesReport; metric: QuantityMetric; entityIds?: string[]; onSelectPeriod?: (id: string) => void; valuesDialog?: QuantityValuesDialog }) {
  const periods = chartPeriodIds(value).map(id => value.periods.find(p => p.window.period_id === id)!);
  if (!periods.length) return <EmptyState title="尚无已结束的趋势期间" description="可切换同进度，或增加趋势周期数。" />;
  const entities = value.entities.filter(entity => entityIds.includes(entity.entity_id));
  const series = entities.length ? entities.map(entity => ({ key: entity.entity_id, name: `${entity.style_code}${entity.sku_id ? ` · ${entity.standard_color} / ${entity.standard_size}` : ""}`, data: periods.map(p => entity.periods[p.window.period_id]?.values[metric] ?? null), partial: periods.map(p => entity.periods[p.window.period_id]?.quality[metric].is_partial ?? true) })) : [{ name: "所选范围合计", data: periods.map(p => p.facts.values[metric]), partial: periods.map(p => p.facts.quality[metric].is_partial) }];
  return <SalesQuantityChart valuesDialog={valuesDialog} mode="bar" metric={metric} labels={periods.map(period => chartPeriodLabel(period, value.query.cycle === "custom"))} onSelectPeriod={onSelectPeriod ? index => onSelectPeriod(periods[index]!.window.period_id) : undefined} series={series} />;
}

export function ReportComparisonChart({ value, metric, entityIds }: { value: SalesReport; metric: QuantityMetric; entityIds: string[] }) {
  const comparisons = value.comparisons?.length ? value.comparisons : value.comparison ? [value.comparison] : [];
  const periods = [...new Set([value.current_period_id, ...comparisons.map(item => item.baseline_period_id)])].map(id => value.periods.find(p => p.window.period_id === id)!).sort((a, b) => a.window.from_date.localeCompare(b.window.from_date) || a.window.to_date.localeCompare(b.window.to_date));
  const ids = periods.map(period => period.window.period_id);
  const entities = value.entities.filter(entity => entityIds.includes(entity.entity_id));
  const series: QuantitySeries[] = entities.length ? entities.map(entity => ({ key: entity.entity_id, name: `${entity.style_code}${entity.sku_id ? ` · ${entity.standard_color} / ${entity.standard_size}` : ""}`,
    data: ids.map(id => entity.periods[id]?.values[metric] ?? null), partial: ids.map(id => entity.periods[id]?.quality[metric].is_partial ?? true),
  })) : [{ name: "所选范围合计", data: periods.map(p => p.facts.values[metric]), partial: periods.map(p => p.facts.quality[metric].is_partial) }];
  const slotWidth = Math.max(value.query.cycle === "custom" ? 136 : 90, series.length * 42 + 40);
  return <div className={css.comparisonViewport} role="region" aria-label="多期间比较图，可横向滚动" tabIndex={0}><div style={{ minWidth: periods.length * slotWidth }}><SalesQuantityChart mode="bar" metric={metric} labels={periods.map(p => `${p.window.period_id === value.current_period_id ? "本期" : "比较"} ${value.query.cycle === "custom" ? chartPeriodLabel(p, true) : p.window.label}`)} series={series} /></div></div>;
}


function chartPeriodLabel(period: SalesReport["periods"][number], custom = false) {
  const window = period.window;
  if (window.from_date === window.to_date) return window.from_date;
  if (custom) return `${window.from_date.slice(2).replaceAll("-", "/")}～${window.to_date.slice(5).replace("-", "/")}`;
  const days = Math.round((Date.parse(window.to_date) - Date.parse(window.from_date)) / 86400000) + 1;
  return `${window.label}${window.is_full_calendar_period ? "" : ` · ${days}天${window.is_open ? "（进行中）" : ""}`}`;
}
