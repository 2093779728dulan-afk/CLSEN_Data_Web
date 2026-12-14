import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { ApiRequestError } from "../../api/client";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { Button, Checkbox, Dialog, FormField, Select, StatusBadge, StatusMessage, Tooltip } from "../../design-system";
import { SalesIconButton } from "./SalesIconAction";
import { MetricValueView, type MetricKind } from "./MetricValueView";
import { AnalysisGroupDialog } from "./AnalysisGroupDialog";
import { loadAnalysisFields, loadSalesAnalysis, loadSalesPreview, type AnalysisQuery, type FieldDirectory, type SalesAnalysis } from "./salesAnalysisApi";
import css from "./SalesAnalysisPanel.module.css";

const core: Array<[Exclude<MetricKind, "sales">, string]> = [["units", "销量（件）"], ["returns", "退货（件）"]];
const auxiliary: Array<[Exclude<MetricKind, "sales">, string]> = [["sessions", "会话"], ["conversion", "件数转化"]];
const extraLabels: Record<string, string> = { sessions_b2b: "B2B 会话", page_views_total: "页面浏览量", page_views_b2b: "B2B 页面浏览量", units_ordered_b2b: "B2B 已订购件数", total_order_items: "订单商品项", total_order_items_b2b: "B2B 订单商品项" };
function failure(error: unknown, fallback: string) {
  if (error instanceof ApiRequestError && error.code === "analytics_response_too_large") return { message: "本次结果较大，请改为按周或按月，或缩短日期范围后重新查询。", retry: false };
  if (error instanceof ApiRequestError && error.status === 409) return { message: "来源版本已变化，请刷新经营数据后重新读取。", retry: false };
  if (error instanceof ApiRequestError && (error.status === 401 || error.status === 403)) return { message: "当前授权不可用，请恢复权限后重新读取。", retry: false };
  return { message: fallback, retry: true };
}
function sourceVersion(value: SalesAnalysis) {
  const p = value.provenance;
  return JSON.stringify([value.site_id, value.report_source_scope_id, p.catalog_version_id, p.identity_version_id, p.return_dedup_snapshot_id, p.site_config_version_id, p.publication_refs.members_digest]);
}
export function SalesAnalysisPanel({ styleId, query, value, refreshing = false, groupKey, onSelectGroup, onSelectSku, analysisUrl, reportUrl }: {
  styleId: string; query: AnalysisQuery; value: SalesAnalysis; refreshing?: boolean;
  groupKey?: string; onSelectGroup?: (key?: string) => void; onSelectSku?: (id: string) => void; analysisUrl?: string; reportUrl?: string;
}) {
  const { generation } = useAuthzGeneration();
  const [extras, setExtras] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceType, setSourceType] = useState<"business_report" | "return_report">("business_report");
  const [page, setPage] = useState(1);
  const [snapshot, setSnapshot] = useState<string>();
  const [retry, setRetry] = useState(0);
  const [source, setSource] = useState<{ key: string; value: SalesAnalysis; fields: FieldDirectory }>();
  const [sourceError, setSourceError] = useState<{ key: string; message: string; retry: boolean }>();
  const sourceKey = JSON.stringify([styleId, generation, query, sourceType, page, snapshot, sourceVersion(value)]);
  const rows = source?.key === sourceKey ? source : undefined;
  const sourceFailure = sourceError?.key === sourceKey ? sourceError : undefined;
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewView, setPreviewView] = useState<"summary" | "trend">("summary");
  const resultView = value.dimension === "total" ? previewView : "breakdown";
  const previewKey = JSON.stringify([styleId, generation, query, resultView, extras, value.snapshot]);
  const [preview, setPreview] = useState<{ key: string; value: Record<string, unknown> }>();
  const [previewError, setPreviewError] = useState<{ key: string; message: string; retry: boolean }>();
  const shownPreview = preview?.key === previewKey ? preview.value : undefined;
  const previewFailure = previewError?.key === previewKey ? previewError : undefined;
  useEffect(() => {
    if (!sourceOpen || refreshing) return;
    const controller = new AbortController();
    const [id, , parameters, type, currentPage, expected, baseline] = JSON.parse(sourceKey) as [string, unknown, AnalysisQuery, typeof sourceType, number, string | undefined, string];
    void Promise.all([loadSalesAnalysis(id, { ...parameters, include_source_fields: true, report_type: type, page: currentPage, page_size: 30, expected_snapshot: expected }, controller.signal), loadAnalysisFields(controller.signal)])
      .then(([result, fields]) => { if (sourceVersion(result) !== baseline) throw new ApiRequestError(409, "analytics_revision_conflict", "Source versions changed"); if (!controller.signal.aborted) { setSource({ key: sourceKey, value: result, fields }); setSourceError(undefined); } })
      .catch((error: unknown) => { if (!controller.signal.aborted) setSourceError({ key: sourceKey, ...failure(error, "源字段读取失败，请重新读取第一页。") }); });
    return () => controller.abort();
  }, [sourceKey, sourceOpen, refreshing, retry]);
  useEffect(() => {
    if (!previewOpen || refreshing) return;
    const controller = new AbortController();
    const [id, , parameters, view, auxiliaryFields, expected] = JSON.parse(previewKey) as [string, unknown, AnalysisQuery, typeof resultView, boolean, string];
    void loadSalesPreview(id, { ...parameters, result_view: view, include_auxiliary: auxiliaryFields, expected_snapshot: expected }, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setPreview({ key: previewKey, value: result }); setPreviewError(undefined); } })
      .catch((error: unknown) => { if (!controller.signal.aborted) setPreviewError({ key: previewKey, ...failure(error, "数据预览读取失败，请重试。") }); });
    return () => controller.abort();
  }, [previewKey, previewOpen, refreshing, retry]);
  function resetSource() { setPage(1); setSnapshot(undefined); setSource(undefined); setSourceError(undefined); }
  const metrics = extras ? [...core, ...auxiliary] : core;
  const fields = rows?.fields.fields.filter(field => field.report_type === sourceType && field.access === "readable") ?? [];
  const units = value.summary.metrics.units;
  const returns = value.summary.metrics.returns;
  const missing = value.source_report_coverage.days.filter(day => day.report_status === "missing");
  return <section className={css.panel} aria-labelledby="sales-analysis-heading" aria-busy={refreshing} inert={refreshing}>
    <div className={css.heading}><div><h2 id="sales-analysis-heading">周期销量与退货</h2><p>{value.summary.from_date} ～ {value.summary.to_date} · {({ day: "按日", week: "按周", month: "按月", quarter: "按季", year: "按年" })[value.grain]}</p></div><div className={css.actions}><Checkbox label="辅助指标" checked={extras} onChange={event => setExtras(event.target.checked)} /><SalesIconButton label="统计口径与来源" icon={<Info />} onClick={() => setRulesOpen(true)} /></div></div>
    <div className={css.summary} aria-label="期间已观测数量">{core.map(([kind, label]) => <div key={kind}><span>{label}</span><MetricValueView metric={value.summary.metrics[kind]} kind={kind} compact /></div>)}</div>
    <div className={css.coverage} aria-label="日报覆盖与完整性"><span>经营 {units.observed_days}/{units.expected_days} 天</span><span>退货 {returns.observed_days}/{returns.expected_days} 天</span><StatusBadge label={returns.source_completeness === "indeterminate" ? "退货完整性未确定" : returns.source_completeness === "partial" ? "退货资料部分" : "退货资料完整"} tone={returns.source_completeness === "complete" ? "good" : "warn"} />{value.platform_identity_review?.state === "not_checked" && <StatusBadge label="平台身份未核对" tone="quiet" />}</div>
    {missing.length > 0 && <StatusMessage kind="warning" title="本期存在缺报">缺少 {missing.length} 份日报，数量为已观察部分。<Button variant="quiet" onClick={() => setRulesOpen(true)}>查看缺报日期</Button></StatusMessage>}
    {value.variants.some(variant => variant.seller_sku_aliases.length === 0) && <StatusMessage kind="warning" title="商品关联未齐">部分 SKU 没有已批准的来源映射，0 不代表已确认没有销售或退货。</StatusMessage>}
    {value.unresolved_return_rows > 0 && <StatusMessage kind="warning" title="退货去重待核">仍有 {value.unresolved_return_rows} 行待核，以下仅统计当前有效事实。</StatusMessage>}
    <div className={css.scroll} role="region" tabIndex={0} aria-label="期间销售趋势"><table><thead><tr><th>期间</th>{value.dimension !== "total" && <th>规格分组</th>}{metrics.map(([kind, label]) => <th key={kind}>{label}</th>)}{value.dimension !== "total" && <th>查看</th>}</tr></thead><tbody>
      {value.periods.flatMap(period => value.dimension === "total" ? [<tr key={period.from_date}><th>{period.from_date} — {period.to_date}</th>{metrics.map(([kind]) => <td key={kind}><MetricValueView metric={period.metrics[kind]} kind={kind} compact percentage /></td>)}</tr>] : (period.groups ?? []).map(group => <tr key={`${period.from_date}:${group.key}`}><th>{period.from_date} — {period.to_date}</th><td title={value.dimension === "sku" ? `SKU ID ${group.key}` : undefined}>{group.label}</td>{metrics.map(([kind]) => <td key={kind}><MetricValueView metric={group.metrics[kind]} kind={kind} compact percentage /></td>)}<td><Button variant="quiet" disabled={!onSelectGroup} onClick={() => onSelectGroup?.(group.key)} aria-label={`查看 ${group.label} 原因与规格`}>原因 / 规格</Button></td></tr>))}
    </tbody></table></div>
    {extras && <><h3>辅助日报指标</h3><dl className={css.extras}>{Object.entries(value.summary.additional_metrics).map(([name, metric]) => <div key={name}><dt>{extraLabels[name] ?? name}</dt><dd><MetricValueView metric={metric} kind="units" compact /></dd></div>)}</dl></>}
    <h3>{value.selected_sku_id ? "当前SKU退货原因" : "整款退货原因"} · {value.reason_quantity_total} 件</h3>
    <AnalysisGroupDialog value={value} groupKey={groupKey} onClose={() => onSelectGroup?.()} onSelectSku={onSelectSku} analysisUrl={analysisUrl} reportUrl={reportUrl} />
    {value.return_reasons.length > 0 ? <div className={css.scroll} role="region" tabIndex={0} aria-label="退货原因汇总"><table><thead><tr><th>原因</th><th>件数</th><th>已观测占比</th></tr></thead><tbody>{value.return_reasons.map(reason => <tr key={reason.code ?? "missing"}><th><Tooltip content={`原始代码：${reason.code ?? "未填写"}`}><span tabIndex={0}>{reason.label}{reason.label_status === "unknown_code" ? "（未识别代码）" : ""}</span></Tooltip></th><td>{reason.quantity}</td><td>{reason.share_of_observed_returns === null ? "—" : `${(Number(reason.share_of_observed_returns) * 100).toFixed(1)}%`}</td></tr>)}</tbody></table></div> : <p>暂无退货原因记录。</p>}
    <Dialog open={rulesOpen} onOpenChange={setRulesOpen} title="统计口径与来源" size="large"><div className={css.rules}>
      <p>{value.summary.from_date} ～ {value.summary.to_date} · {value.provenance.reporting_timezone}；周从周一、月从月初、季度及年份按自然周期划分，首尾按所选日期截取。</p>
      <p>按{value.provenance.return_basis === "event_date" ? "退货事件日期" : "报表日期"}统计有效去重件数；原因占比不代表销售批次最终退货率。缺报不补零、不估算完整周期。</p>
      {value.platform_identity_review && <p>平台身份：{typeof value.platform_identity_review.message === "string" ? value.platform_identity_review.message : "请结合站点待核清单判断关联完整性。"}</p>}
      {missing.length > 0 && <div><h3>缺报日期</h3><ul>{missing.map(day => <li key={`${day.report_type}:${day.report_date}`}>{day.report_type === "business_report" ? "经营" : "退货"} {day.report_date}</li>)}</ul></div>}
      <p>Agent 数据仅预览本次筛选下的结构化结果，不会发送至外部 Agent。汇总、趋势和维度拆分使用相同口径；商品身份与数量分别列出。</p>
      <p>日报源字段按页读取，百分数除以 100 转为比例，不跨日直接平均；本入口不包含订单号或买家备注。</p>
      {extras && <p>B2B 已包含在总量中；会话合计不是去重访客，订单商品项不是独立订单数。件数转化为汇总销量除以汇总会话，可超过 100%。</p>}
      <p>{value.provenance.fact_basis === "current" ? "当前事实" : "目录快照"}；来源范围 {value.report_source_scope_id}；目录版本 {value.provenance.catalog_version}；去重快照 {value.provenance.return_dedup_snapshot_id}；读取时间 {value.provenance.consistent_as_of}。{value.warnings.join(" ")}</p><p>查询快照 {value.snapshot}</p>
    </div></Dialog>
    <Button aria-expanded={previewOpen} onClick={() => setPreviewOpen(current => !current)}>{previewOpen ? "收起 Agent 可读取的数据" : "查看 Agent 可读取的数据"}</Button>
    {previewOpen && <section aria-label="Agent 可读取的数据"><h3>Agent 可读取的数据</h3>
      {value.dimension === "total" && <FormField label="数据形式"><Select value={previewView} onChange={event => setPreviewView(event.target.value as typeof previewView)}><option value="summary">期间汇总</option><option value="trend">周期趋势</option></Select></FormField>}
      {previewFailure ? <StatusMessage kind="danger" title="预览读取失败">{previewFailure.message}{previewFailure.retry && <Button onClick={() => setRetry(current => current + 1)}>重试预览</Button>}</StatusMessage> : !shownPreview ? <p role="status">正在读取数据…</p> : <pre className={css.json} tabIndex={0}>{JSON.stringify(shownPreview, null, 2)}</pre>}
    </section>}
    <Button aria-expanded={sourceOpen} onClick={() => setSourceOpen(current => !current)}>{sourceOpen ? "收起日报源字段" : "查看日报源字段"}</Button>
    {sourceOpen && <><FormField label="源报表类型"><Select value={sourceType} onChange={event => { setSourceType(event.target.value as typeof sourceType); resetSource(); }}><option value="business_report">经营日报</option><option value="return_report">退货日报</option></Select></FormField>
      {sourceFailure ? <StatusMessage kind="danger" title="源字段读取失败">{sourceFailure.message}{sourceFailure.retry && <Button onClick={() => { resetSource(); setRetry(current => current + 1); }}>重新读取源字段</Button>}</StatusMessage> : !rows ? <p role="status">正在读取源字段…</p> : <><div className={css.scroll} role="region" tabIndex={0} aria-label="日报源字段"><table><thead><tr><th>报表日期</th>{fields.map(field => <th key={field.key}>{field.source_header}</th>)}</tr></thead><tbody>{rows.value.observations.map(row => <tr key={row.source_key_id}><td>{row.report_date}</td>{fields.map(field => <td key={field.key}>{row.values[field.key] === null || row.values[field.key] === undefined ? "未提供" : String(row.values[field.key])}</td>)}</tr>)}</tbody></table></div><p>第 {page} 页 · {rows.value.has_more ? "还有后续记录" : "当前查询已读至末页"}</p><Button disabled={!rows.value.has_more} onClick={() => { setSnapshot(rows.value.snapshot); setPage(current => current + 1); }}>下一页源字段</Button><Button disabled={page === 1} onClick={resetSource}>返回第一页</Button></>}
    </>}
  </section>;
}
