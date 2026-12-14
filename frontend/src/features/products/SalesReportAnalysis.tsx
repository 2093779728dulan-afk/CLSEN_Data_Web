import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChartLine, ChevronRight, Eraser, FileSearch, Info, MessageSquareText, Table2, Undo2 } from "lucide-react";
import { Button, Dialog, LinkButton, Table, Tooltip, Select } from "../../design-system";
import { SalesIconButton, SalesIconLink } from "./SalesIconAction";
import { SalesRankingChart } from "./SalesQuantityChart";
import { QuantityBars, ReportReturnReasons } from "./SalesReportCharts";
import { quantity, quantityDifference, returnRatioLabel, returnRatioHint, type QuantityMetric } from "./salesReportPresentation";
import { ReturnReasonsSummary, SalesReturnRankingDialog } from "./SalesReturnRankingDialog";
import type { SalesReport } from "./salesReportsApi";
import css from "./SalesReports.module.css";
import { ReturnCommentsDialog } from "./ReturnCommentsDialog";

type Entity = SalesReport["entities"][number];
const entityLabel = (entity: Entity) => `${entity.style_code}${entity.sku_id ? ` · ${entity.standard_color} / ${entity.standard_size}` : ""}`;
const ownReasons = (entity: Entity, value: SalesReport) => entity.periods[value.current_period_id]?.return_reasons ?? [];

/** Visual sales ranking and return charts share the same entity selection. */
export function SalesReportAnalysis({ value, reportUrl, dailyUrl, onDrill, onHighlight, onQuality, onExcluded, onRefresh }: {
  value: SalesReport; reportUrl: string; dailyUrl: string; onQuality?: () => void; onExcluded?: () => void; onRefresh?: () => void;
  onDrill: (id: string) => void; onHighlight: (id?: string, metric?: QuantityMetric) => void;
}) {
  const current = value.periods.find(period => period.window.period_id === value.current_period_id)!;
  const [params, setParams] = useSearchParams();
  const completeKind = params.get("return_ranking");
  const completeReason = current.facts.return_reasons.find(item => item.code === (params.has("ranking_reason") ? params.get("ranking_reason") : null));
  const completePage = Math.max(1, Math.min(10000, Number(params.get("ranking_page")) || 1));
  function rankingView(kind?: "returns" | "reason" | "units", code?: string | null, page = 1) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      for (const key of ["return_ranking", "ranking_reason", "ranking_page"]) next.delete(key);
      if (kind) { next.set("return_ranking", kind); if (code != null) next.set("ranking_reason", code); if (page > 1) next.set("ranking_page", String(page)); }
      return next;
    });
  }
  const [salesOrder, setSalesOrder] = useState<"highest_units" | "lowest_units" | "all">(value.query.style_ids?.length || value.query.sku_ids?.length ? "all" : "highest_units");
  const [focusId, setFocusId] = useState<string>();
  const [reasonCode, setReasonCode] = useState<string | null | undefined>();
  const [details, setDetails] = useState<"sales" | "returns">();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [baselineChoice, setBaselineChoice] = useState<string>();
  const comparisons = value.comparisons?.length ? value.comparisons : value.comparison ? [value.comparison] : [];
  const baselineId = comparisons.some(item => item.baseline_period_id === baselineChoice) ? baselineChoice : comparisons[0]?.baseline_period_id;
  const baseline = value.periods.find(period => period.window.period_id === baselineId);
  const focused = value.entities.find(entity => entity.entity_id === focusId);
  const focusFacts = focused?.periods[value.current_period_id] ?? current.facts;
  const ratio = focused ? focused.return_sales_ratio : value.return_sales_ratio;
  const reason = current.facts.return_reasons.find(item => item.code === reasonCode)
    ?? [...current.facts.return_reasons].sort((a, b) => b.quantity - a.quantity)[0];
  const reasonRanking = value.reason_rankings?.find(item => item.code === reason?.code)?.ranking;
  const ranking = salesOrder === "all" ? undefined : value.rankings[salesOrder];
  const rankedSalesEntities = ranking ? ranking.entries.map(entry => value.entities.find(entity => entity.entity_id === entry.entity_id)!)
    : [...value.entities].sort((a, b) => (b.periods[value.current_period_id]?.values.units ?? -1) - (a.periods[value.current_period_id]?.values.units ?? -1) || a.entity_id.localeCompare(b.entity_id));
  const salesEntities = focused && !rankedSalesEntities.some(entity => entity.entity_id === focusId) ? [focused, ...rankedSalesEntities] : rankedSalesEntities;
  const maximum = Math.max(1, ...salesEntities.map(entity => entity.periods[value.current_period_id]?.values.units ?? 0));
  function focus(id?: string, metric?: QuantityMetric) { setFocusId(id); setDetails(undefined); onHighlight(id, metric); }
  function detailUrl(entity: Pick<Entity, "style_id" | "sku_id">, returns = false) {
    return `/products/daily?from=${current.window.from_date}&to=${current.window.to_date}&return_basis=${value.query.return_basis}&${entity.sku_id ? `sku_ids=${entity.sku_id}` : `style_ids=${entity.style_id}`}${returns ? "&report_type=return_report" : ""}`;
  }
  function analysisUrl(entity: Pick<Entity, "style_id" | "sku_id">) {
    const params = new URLSearchParams({ from: current.window.from_date, to: current.window.to_date, fact_basis: "current", return_basis: value.query.return_basis ?? "event_date", grain: value.query.cycle === "custom" ? "month" : value.query.cycle ?? "week", dimension: entity.sku_id ? "sku" : "color" });
    if (entity.sku_id) params.set("sku_id", entity.sku_id);
    return `/products/${entity.style_id}?${params}`;
  }
  const analysisLink = (entity: Entity) => <LinkButton variant="quiet" className={css.analysisTextLink} aria-label={`查看 ${entityLabel(entity)} 颜色 / 尺码分析`} to={analysisUrl(entity)} state={{ reportUrl }}>颜色 / 尺码</LinkButton>;
  const rows = (ids: { entity_id: string; rank: number }[], code?: string | null) => ids.map(entry => {
    const entity = value.entities.find(item => item.entity_id === entry.entity_id)!;
    const facts = entity.periods[value.current_period_id];
    return { id: entity.entity_id, label: entityLabel(entity), ratio: code === undefined ? entity.return_sales_ratio : undefined, value: code !== undefined
      ? facts?.values.returns == null ? null : ownReasons(entity, value).find(item => item.code === code)?.quantity ?? 0
      : facts?.values.returns ?? null };
  });
  return <>
    {commentsOpen && <ReturnCommentsDialog value={value} focused={focused} reasonCode={reasonCode} reportUrl={reportUrl} analysisTo={analysisUrl} onClose={() => setCommentsOpen(false)} />}
    <section className={`${css.card} ${css.salesAnalysis}`} aria-label="销量分析">
      <div className={css.sectionHeading}><h2>销量分析</h2><div className={css.row}>
        {value.selected_entity_count > 1 && <div className={css.segmented} role="group" aria-label="销量排序">{([["highest_units", "销量最高"], ["lowest_units", "销量最低"], ["all", "对象明细"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={salesOrder === id} onClick={() => setSalesOrder(id)}>{label}</button>)}</div>}
        <SalesIconButton label="销量数量明细" icon={<Table2 />} variant="quiet" onClick={() => setDetails("sales")} />
        <SalesIconLink label="查看日报总表" icon={<FileSearch />} to={dailyUrl} state={{ reportUrl }} />
      </div></div>
      <div className={css.salesRankLegend}><span><i />本期</span>{baseline && <span><i data-baseline />{comparisons.length > 1 ? <Select className={css.rankBaseline} aria-label="排行比较期间" value={baselineId} onChange={event => setBaselineChoice(event.target.value)}>{[...comparisons].sort((a, b) => a.baseline_period_id.localeCompare(b.baseline_period_id)).map(item => <option key={item.baseline_period_id} value={item.baseline_period_id}>{value.periods.find(period => period.window.period_id === item.baseline_period_id)?.window.label}</option>)}</Select> : baseline.window.label}</span>}</div>
      <SalesRankingChart baselineLabel={baseline?.window.label} onSelect={id => focus(focusId === id ? undefined : id, "units")} rows={salesEntities.map(entity => {
        const facts = entity.periods[value.current_period_id]!;
        const previous = baselineId ? entity.periods[baselineId] : undefined;
        return { id: entity.entity_id, label: `${entityLabel(entity)}${!rankedSalesEntities.some(item => item.entity_id === entity.entity_id) ? " · 联动" : ""}`, value: facts.values.units, baseline: previous?.values.units ?? null, partial: facts.quality.units.is_partial, baselinePartial: previous?.quality.units.is_partial ?? true };
      })} />
      <div className={css.salesMeta}><Button variant="quiet" className={css.rankingDetails} onClick={() => rankingView("units")} aria-label="查看完整销量排行">完整排行<ChevronRight size={14} aria-hidden="true" /></Button><Tooltip content={ranking ? `参评 ${ranking.total_eligible} · 排除 ${ranking.excluded_count}${ranking.has_more ? ` · 前 ${ranking.entries.length} 项，边界另有 ${ranking.cutoff_tie_count} 个并列` : ""}；* 部分数据，? 数量未知，缺报不补零` : `已载入 ${value.entities.length}/${value.selected_entity_count} 个对象；* 部分数据，? 数量未知，缺报不补零`}><button type="button" className={css.qualityLink} onClick={onQuality}>{ranking ? `${ranking.entries.length}/${ranking.total_eligible}` : `${value.entities.length}/${value.selected_entity_count}`} {value.query.dimension === "sku" ? "SKU" : "款"}{ranking?.excluded_count ? ` · 排除 ${ranking.excluded_count}` : ""}</button></Tooltip>{focused && <div className={css.salesFocus}><span className={css.badge}>{entityLabel(focused)}</span><SalesIconButton label={`查看 ${entityLabel(focused)} 趋势`} icon={<ChartLine />} variant="quiet" onClick={() => onDrill(focused.entity_id)} />{analysisLink(focused)}<SalesIconLink label="日报与源字段" icon={<Table2 />} state={{ reportUrl }} to={detailUrl(focused)} /><SalesIconButton label="清除销量联动" icon={<Eraser />} variant="quiet" onClick={() => focus()} /></div>}</div>
      <Dialog open={details === "sales"} onOpenChange={open => setDetails(open ? "sales" : undefined)} title="销量数量明细" size="large" contentClassName={css.reportDialog}>      <div className={css.scroll}><Table aria-label="经营对象周期对比"><thead><tr><th>款式 / 颜色 / 尺码</th><th>销量</th><th>销量对比</th><th>查看</th></tr></thead><tbody>{salesEntities.map(entity => {
        const facts = entity.periods[value.current_period_id]!;
        const comparisons = entity.comparisons?.length ? entity.comparisons : entity.comparison ? [entity.comparison] : [];
        return <tr key={entity.entity_id} data-focused={focusId === entity.entity_id}>
          <th><Button variant="quiet" title={`映射 ${entity.mapped_sku_count}/${entity.selected_sku_count} SKU`} aria-pressed={focusId === entity.entity_id} onClick={() => focus(focusId === entity.entity_id ? undefined : entity.entity_id, "units")}>{entityLabel(entity)}</Button>{focusId === entity.entity_id && <span className={css.badge}>联动</span>}{entity.mapped_sku_count < entity.selected_sku_count && <small className={css.entitySubtitle}>映射 {entity.mapped_sku_count}/{entity.selected_sku_count} SKU</small>}</th>
          <td><strong>{quantity(facts.values.units)}</strong>{facts.quality.units.is_partial && <span className={css.muted}> · 部分</span>}<span className={css.inlineQuantityTrack} aria-hidden="true"><span style={{ width: `${(facts.values.units ?? 0) / maximum * 100}%` }} /></span></td>
          <td><div className={css.inlineComparisons}>{[...comparisons].sort((a, b) => a.baseline_period_id.localeCompare(b.baseline_period_id)).map(item => <div key={item.baseline_period_id}><Tooltip content={`基准 ${quantity(entity.periods[item.baseline_period_id]?.values.units)}${!item.units.comparable ? " · 不可比" : ""}`}><span tabIndex={0}>{value.periods.find(period => period.window.period_id === item.baseline_period_id)?.window.label}</span></Tooltip><strong title={item.units.observed_difference == null ? "暂无对比" : undefined}>{quantityDifference(item.units.observed_difference)}{!item.units.comparable && item.units.observed_difference != null ? " · 部分" : ""}</strong></div>)}</div></td>
          <td><div className={css.row}><SalesIconButton label={`查看 ${entityLabel(entity)} 趋势`} icon={<ChartLine />} variant="quiet" onClick={() => onDrill(entity.entity_id)} /><SalesIconLink label="日报与源字段" icon={<Table2 />} state={{ reportUrl }} to={detailUrl(entity)} />{analysisLink(entity)}</div></td>
        </tr>;
      })}</tbody></Table>{!salesEntities.length && <p className={css.empty}>暂无可排行的已观察数量</p>}</div></Dialog>
    </section>
    <section className={`${css.card} ${css.returnAnalysis}`} aria-label="退货分析">
      <div className={css.sectionHeading}><div className={css.inlineHeading}><Undo2 size={18} /><h2>退货分析</h2>{focused && <span className={css.analysisSelection}>{focused.sku_id ? "SKU" : "款式"}：{entityLabel(focused)}</span>}{reasonCode !== undefined && <span className={css.analysisSelection}>原因：{reason?.label}</span>}</div><div className={css.row}>
        {reasonCode !== undefined && <Button variant="quiet" aria-label="清除所选原因" onClick={() => setReasonCode(undefined)}>清除原因</Button>}{focused && <Button variant="quiet" aria-label="清除联动对象" onClick={() => focus()}>{focused.sku_id ? "清除SKU" : "清除款式"}</Button>}
        <SalesIconButton label="退货数量明细" icon={<Table2 />} variant="quiet" onClick={() => setDetails("returns")} />
        <SalesIconButton label="买家退货备注" icon={<MessageSquareText />} variant="quiet" onClick={() => setCommentsOpen(true)} />
      </div></div>
      <div className={css.returnCharts} data-single={value.selected_entity_count <= 1}>
        <div className={css.reasonComposition}>{value.query.include_return_sales_ratio && <div className={css.returnRatio} aria-label="同期退销比"><Tooltip content={returnRatioHint(ratio)}><span tabIndex={0}>同期退销比 <Info size={14} /></span></Tooltip><strong>{returnRatioLabel(ratio)}</strong>{ratio?.value != null && ratio.is_partial && <span className={css.badge}>部分</span>}</div>}<h3 aria-label="退货原因构成">退货原因构成{focusFacts.quality.returns.is_partial && <span className={css.badge}>部分</span>}</h3>{focused && <p className={css.muted}>{entityLabel(focused)}</p>}<ReportReturnReasons value={value} facts={focusFacts} compact onSelectReason={setReasonCode} scopeLabel={focused ? entityLabel(focused) : "当前报告范围"} selectedCode={reason?.code} /></div>
        {value.selected_entity_count > 1 && <>
          <div className={css.returnRanking}><h3>退货最多</h3><QuantityBars tone="returns" label="退货最多排行" actionLabel="联动" onSelect={id => focus(id, "returns")} selectedId={focusId} rows={rows(value.rankings.highest_returns!.entries)} /><RankingScope onQuality={onExcluded ?? onQuality} ranking={value.rankings.highest_returns!} dimension={value.query.dimension} onDetails={() => rankingView("returns")} detailsLabel="查看完整退货排行" /></div>
          <div className={css.reasonRanking}><h3>{reason ? `${reason.label} · ${value.query.dimension === "sku" ? "SKU" : "款式"}排行` : "退货理由 · 对象排行"}</h3>{focused && reason && !focusFacts.return_reasons.some(item => item.code === reason.code) && <p className={css.muted}>{entityLabel(focused)} · {reason.label}：{focusFacts.values.returns == null ? "未知" : "0 件"}</p>}{reasonRanking ? <><QuantityBars tone="reason" label="退货理由对象排行" actionLabel="联动" selectedId={focusId} onSelect={id => focus(id, "returns")} rows={rows(reasonRanking.entries, reason!.code)} /><RankingScope onQuality={onExcluded ?? onQuality} ranking={reasonRanking} dimension={value.query.dimension} onDetails={() => rankingView("reason", reason!.code)} detailsLabel={`查看${reason!.label}完整排行`} /></> : <p className={css.empty}>{reason ? "当前报告未提供理由对象排行" : "暂无已观察退货原因"}</p>}</div>
        </>}
      </div>
      <Dialog open={details === "returns"} onOpenChange={open => setDetails(open ? "returns" : undefined)} title="退货数量明细" size="large" contentClassName={css.reportDialog}><div className={css.audit}><p>已载入 {value.entities.length} / {value.selected_entity_count} 个对象{focused ? ` · ${entityLabel(focused)}` : ""}；缺报不补零。</p><div className={`${css.rankingTableScroll} ${css.compactRankingActions}`}><Table aria-label="退货对象明细"><thead><tr><th>款式 / SKU</th><th>退货</th>{value.query.include_return_sales_ratio && <th>同期退销比</th>}<th>退货理由（件）</th><th>查看</th></tr></thead><tbody>{(focused ? [focused] : value.entities).map(entity => <tr key={entity.entity_id}><th>{entityLabel(entity)}</th><td>{quantity(entity.periods[value.current_period_id]?.values.returns)}{entity.periods[value.current_period_id]?.quality.returns.is_partial ? " · 部分" : ""}</td>{value.query.include_return_sales_ratio && <td><Tooltip content={returnRatioHint(entity.return_sales_ratio)}><span tabIndex={0}>{returnRatioLabel(entity.return_sales_ratio)}{entity.return_sales_ratio?.value != null && entity.return_sales_ratio.is_partial ? "*" : ""}</span></Tooltip></td>}<td>{(ownReasons(entity, value).length ? <ReturnReasonsSummary reasons={ownReasons(entity, value)} /> : entity.periods[value.current_period_id]?.values.returns === 0 ? "无退货" : "暂无已观察原因")}</td><td><div className={css.rankingRowActions}><SalesIconLink variant="quiet" label={`查看 ${entityLabel(entity)} 颜色 / 尺码分析`} icon={<ChartLine />} state={{ reportUrl }} to={analysisUrl(entity)} /><SalesIconLink variant="quiet" label="日报与源字段" icon={<Table2 />} state={{ reportUrl }} to={detailUrl(entity, true)} /></div></td></tr>)}</tbody></Table></div></div></Dialog>
    </section>
    {(completeKind === "returns" || completeKind === "units" || completeKind === "reason" && completeReason) && <SalesReturnRankingDialog key={`${value.source_reference}:${completeKind}:${JSON.stringify(completeReason?.code)}`} value={value} metric={completeKind === "units" ? "units" : "returns"} reason={completeKind === "reason" ? completeReason : undefined} page={completePage} onPageChange={page => rankingView(completeKind === "reason" ? "reason" : completeKind === "units" ? "units" : "returns", completeKind === "reason" ? completeReason?.code : undefined, page)} onClose={() => rankingView()} onRefresh={onRefresh} analysisTo={analysisUrl} dailyTo={item => detailUrl(item, completeKind !== "units")} reportUrl={reportUrl} />}
  </>;
}

function RankingScope({ ranking, onQuality, dimension, onDetails, detailsLabel }: {
  onQuality?: () => void; ranking: NonNullable<SalesReport["reason_rankings"]>[number]["ranking"];
  dimension?: "style" | "sku"; onDetails?: () => void; detailsLabel: string;
}) {
  const unit = dimension === "sku" ? "个 SKU" : "款";
  return <div className={css.rankingScope}>
    <div className={css.rankingScopeSummary}><Tooltip content="按件数从高到低排列，含真实零值；完整排行按同一范围分页，未知数量不按零计算。"><span tabIndex={0}>{ranking.has_more ? `显示 ${ranking.entries.length} / ${ranking.total_eligible} ${unit}` : `全部 ${ranking.total_eligible} ${unit}`}</span></Tooltip>{onDetails && <Button variant="quiet" className={css.rankingDetails} onClick={onDetails} aria-label={detailsLabel}>完整排行<ChevronRight size={14} aria-hidden="true" /></Button>}</div>
    {ranking.has_more && ranking.cutoff_tie_count > 0 && <span className={css.rankingTie}>另有 {ranking.cutoff_tie_count} {unit}与末位并列</span>}
    {ranking.excluded_count > 0 && (onQuality ? <Button variant="quiet" className={css.rankingExcluded} icon={<Info size={14} />} onClick={onQuality}>{ranking.excluded_count} {unit}未参与排行</Button> : <span className={css.rankingTie}>{ranking.excluded_count} {unit}未参与排行</span>)}
  </div>;
}
