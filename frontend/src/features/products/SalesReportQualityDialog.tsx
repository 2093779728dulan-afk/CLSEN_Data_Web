import { useEffect, useState } from "react";
import { ApiRequestError } from "../../api/client";
import { Button, Dialog, LinkButton, Select, StatusMessage, Table } from "../../design-system";
import { readReportQuality, type ReportQuality, type SalesReport } from "./salesReportsApi";
import css from "./SalesReports.module.css";

const explanations: Record<string, string> = { publication_missing: "日报未发布，数量未知", identity_unmapped: "未建立销售来源映射", inactive_excluded: "停用对象未纳入排行", units_unknown: "销量未知", returns_unknown: "退货数量未知" };
type Filter = NonNullable<ReportQuality["query"]["quality_filter"]>;
export function SalesReportQualityDialog({ value, open, onClose, onRefresh, reportUrl, initialFilter = "all" }: { value: SalesReport; open: boolean; onClose: () => void; onRefresh: () => void; reportUrl: string; initialFilter?: Filter }) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [cursor, setCursor] = useState<{ page: number; snapshot?: string }>({ page: 1 });
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; value: ReportQuality }>();
  const [failure, setFailure] = useState<{ key: string; message: string; status?: number }>();
  const key = JSON.stringify([value.source_reference, filter, cursor, retry]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void readReportQuality({ ...value.query, as_of: value.as_of, expected_source: value.source_reference, quality_filter: filter, page: cursor.page, expected_snapshot: cursor.snapshot }, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setLoaded({ key, value: result }); setFailure(undefined); } })
      .catch((error: unknown) => { if (!controller.signal.aborted) setFailure({ key, status: error instanceof ApiRequestError ? error.status : undefined, message: error instanceof ApiRequestError && error.status === 409 ? "来源或筛选已变化，请刷新报告后重新查看。" : error instanceof ApiRequestError && [401, 403].includes(error.status) ? "当前授权不可用，请恢复权限后重新读取。" : error instanceof ApiRequestError && error.code === "analytics_response_too_large" ? "明细结果较大，请缩小日期或对象范围。" : "质量明细读取失败，请重试。" }); });
    return () => controller.abort();
  }, [open, key, value, filter, cursor]);
  const returnUrl = new URL(reportUrl, "http://local"); returnUrl.searchParams.set("quality", filter);
  const error = failure?.key === key ? failure : undefined;
  const result = !error && loaded?.key === key ? loaded.value : undefined;
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }} title="数据质量与排除说明" size="large" contentClassName={css.reportDialog}><div className={css.audit}>
    <div className={css.row}><Select aria-label="质量明细类型" value={filter} onChange={event => { setFilter(event.target.value as Filter); setCursor({ page: 1 }); }}><option value="all">全部问题</option><option value="missing">缺报日期</option><option value="unmapped">未映射 SKU</option><option value="excluded">排行排除对象</option></Select></div>
    {error ? <StatusMessage kind="danger" title="质量明细未读取">{error.message}{error.status === 409 ? <Button onClick={() => { onClose(); onRefresh(); }}>刷新当前报告</Button> : ![401, 403, 422].includes(error.status ?? 0) && <Button onClick={() => setRetry(n => n + 1)}>重新读取质量明细</Button>}</StatusMessage> : !result ? <p role="status">正在读取质量明细…</p> : <>
      <p>{result.window.from_date} ～ {result.window.to_date} · 全部所选 {result.selected_entity_count} 个对象</p>
      <p>缺报：销售 {result.counts.missing_business_days} 天、退货 {result.counts.missing_return_days} 天 · 未映射 {result.counts.unmapped_skus} SKU · 排除 {result.counts.excluded_entities} 个对象（销量 {result.counts.excluded_units}、退货 {result.counts.excluded_returns}）</p>
      <p className={css.muted}>未映射不代表存在漏报。排除对象按稳定身份去重，原因可重叠；部分映射仍参与已观察数量排行。所选范围去重待核 {result.counts.selected_unresolved_return_rows ?? 0} 行。退货事件完整性：{({ complete: "完整", partial: "部分", indeterminate: "尚不能确定" } as Record<string, string>)[result.return_event_completeness] ?? result.return_event_completeness}。</p>
      <p>站点来源行（不归因于所选款式）：未匹配销售 {result.site_quality.unmatched_business_rows}、退货 {result.site_quality.unmatched_return_rows}；排除销售 {result.site_quality.excluded_business_rows}、退货 {result.site_quality.excluded_return_rows}；去重待核 {result.site_quality.unresolved_return_rows} 行。</p>
      <div className={css.qualityTableScroll}><Table aria-label="质量问题明细"><thead><tr><th>日期 / 对象</th><th>规格</th><th>具体原因</th><th>查看</th></tr></thead><tbody>{result.items.map(item => <tr key={item.key}><th>{item.label}{item.report_type ? item.report_type === "business_report" ? " · 销售日报" : " · 退货日报" : ""}</th><td>{item.sku_id ? `${item.standard_color} / ${item.standard_size}` : "—"}</td><td>{item.reasons.map(reason => explanations[reason] ?? reason).join("；")}</td><td>{item.style_id ? <LinkButton variant="quiet" to={`/catalog/styles/${item.style_id}?return_to=${encodeURIComponent(`${returnUrl.pathname}${returnUrl.search}`)}`} state={{ reportUrl }}>商品资料</LinkButton> : <LinkButton variant="quiet" to={`/products/availability?from=${result.window.from_date}&to=${result.window.to_date}`} state={{ reportUrl }}>供数范围</LinkButton>}</td></tr>)}</tbody></Table></div>
      {!result.total_items && <p>当前类型无质量问题；真零与未发布分别解释。</p>}
      <div className={css.row}><span>第 {result.page} 页 · 共 {result.total_items} 项</span><Button disabled={result.page <= 1} onClick={() => setCursor({ page: result.page - 1, snapshot: result.snapshot })}>上一页</Button><Button disabled={!result.has_more} onClick={() => setCursor({ page: result.next_page!, snapshot: result.snapshot })}>下一页</Button></div>
    </>}
  </div></Dialog>;
}
