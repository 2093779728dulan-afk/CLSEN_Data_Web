import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, FileSearch, RefreshCw, SlidersHorizontal } from "lucide-react";
import { ApiRequestError } from "../../api/client";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { Checkbox, Dialog, EmptyState, StatusMessage, Table } from "../../design-system";
import { SalesIconButton } from "./SalesIconAction";
import { readSalesRecords, type RecordsQuery, type SalesRecords } from "./salesRecordsApi";
import { loadAnalysisFields, type FieldDirectory } from "./salesAnalysisApi";
import { analyticsError } from "./analyticsError";
import css from "./SalesReports.module.css";

/** Row-level tracing only. Report quantities and analysis remain in the overview. */
export function SalesRecordsPanel({ query, onReportTypeChange }: { query: RecordsQuery; onReportTypeChange: (type: "business_report" | "return_report") => void }) {
  const { generation } = useAuthzGeneration();
  const type = query.report_type ?? "business_report";
  const [cursor, setCursor] = useState<{ page: number; snapshot?: string }>({ page: 1 });
  const [retry, setRetry] = useState(0);
  const [more, setMore] = useState(false);
  const [audit, setAudit] = useState(false);
  const [fields, setFields] = useState<FieldDirectory>();
  const [fieldError, setFieldError] = useState(false);
  const [loaded, setLoaded] = useState<{ key: string; value: SalesRecords }>();
  const [failed, setFailed] = useState<{ key: string; message: string; recoverable: boolean }>();
  const key = JSON.stringify([generation, query, type, cursor, retry]);
  useEffect(() => {
    const controller = new AbortController();
    const [, scope, reportType, page] = JSON.parse(key) as [number, RecordsQuery, typeof type, typeof cursor];
    void readSalesRecords({ ...scope, report_type: reportType, page: page.page, page_size: 30, expected_snapshot: page.snapshot }, controller.signal)
      .then(value => { if (!controller.signal.aborted) { setLoaded({ key, value }); setFailed(undefined); } })
      .catch((reason: unknown) => { if (!controller.signal.aborted) { const failure = analyticsError(reason, "日报记录读取失败，请重试。"); setFailed({ key, message: reason instanceof ApiRequestError && reason.status === 409 ? "来源已变化，请重新读取第一页。" : reason instanceof ApiRequestError && [401, 403].includes(reason.status) ? "当前授权不可用，请恢复权限后重新读取。" : failure.message ?? "日报记录读取失败，请重试。", recoverable: reason instanceof ApiRequestError && reason.status === 409 || failure.retry }); } });
    return () => controller.abort();
  }, [key]);
  useEffect(() => {
    if (!more) return;
    const controller = new AbortController();
    void loadAnalysisFields(controller.signal).then(value => { if (!controller.signal.aborted) { setFields(value); setFieldError(false); } }).catch(() => { if (!controller.signal.aborted) { setFields(undefined); setFieldError(true); } });
    return () => controller.abort();
  }, [more, generation]);
  const value = loaded?.key === key && failed?.key !== key ? loaded.value : undefined;
  const error = failed?.key === key ? failed : undefined;
  const mainKeys = type === "business_report" ? ["sku", "child_asin", "units_ordered"] : ["sku", "asin", "return_date", "quantity", "reason"];
  const extraFields = fields?.fields.filter(field => field.report_type === type && field.access === "readable" && !mainKeys.includes(field.key)) ?? [];
  const labels: Record<string, string> = { sku: "Seller SKU", child_asin: "ASIN", asin: "ASIN", units_ordered: "销量", return_date: "退货时间（站点）", quantity: "退货件数", reason: "退货理由" };
  const columns = [...mainKeys.map(key => ({ key, label: labels[key]! })), ...(more ? extraFields.map(field => ({ key: field.key, label: field.source_header })) : [])];
  const missing = value?.source_report_coverage.days.filter(day => day.report_type === type && day.report_status === "missing") ?? [];
  function first() { setCursor({ page: 1 }); setRetry(n => n + 1); }
  return <section className={css.card} aria-label="日报记录">
    <div className={css.sectionHeading}><div className={css.segmented} role="group" aria-label="日报类型">{([["business_report", "销售日报"], ["return_report", "退货日报"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={type === id} onClick={() => { onReportTypeChange(id); setCursor({ page: 1 }); }}>{label}</button>)}</div><div className={css.row}><SalesIconButton label="更多源字段" icon={<SlidersHorizontal />} aria-pressed={more} variant="quiet" onClick={() => setMore(!more)} /><SalesIconButton label="记录来源与异常" icon={<FileSearch />} variant="quiet" disabled={!value} onClick={() => setAudit(true)} /></div></div>
    {error && <StatusMessage kind="danger" title="日报记录读取失败">{error.message}{error.recoverable && <SalesIconButton label="重新读取第一页" icon={<RefreshCw />} onClick={first} />}</StatusMessage>}
    {more && fieldError && <StatusMessage kind="warning" title="字段目录读取失败">记录仍可查看；关闭“更多源字段”后重新打开可重试。</StatusMessage>}
    {!value && !error && <p role="status">正在读取日报记录…</p>}
    {value && <>
      {(value.unmapped_sku_count > 0 || value.platform_identity_state === "pending" || missing.length > 0) && <div className={css.row}><span className={css.badge}>{value.unmapped_sku_count ? `${value.unmapped_sku_count} 个SKU未映射 · ` : ""}{missing.length ? `${missing.length} 天缺报 · ` : ""}{value.platform_identity_state === "pending" ? "平台身份待核" : "查看来源核对"}</span><SalesIconButton label="查看记录异常" icon={<FileSearch />} variant="quiet" onClick={() => setAudit(true)} /></div>}
      {!value.observations.length ? <EmptyState title="当前范围没有可显示的有效记录" description="请结合缺报、未映射和去重状态判断；无记录不等于零销量或零退货。" /> : <div className={`${css.scroll} ${css.recordsScroll}`} tabIndex={0} role="region" aria-label="日报源记录，可横向滚动"><Table aria-label="日报源记录"><thead><tr><th>报表日期</th><th>款式 / 颜色 / 尺码</th>{columns.map(column => <th key={column.key}>{column.label}</th>)}<th>发布版本</th><th>来源行</th></tr></thead><tbody>{value.observations.map(row => <tr key={row.source_key_id}><td>{row.report_date}</td><th>{row.style_code}<small className={css.entitySubtitle}>{row.standard_color} / {row.standard_size} · SKU {row.sku_id}</small></th>{columns.map(column => <td key={column.key}>{column.key === "reason" ? <span title={String(row.values.reason ?? "未填写")}>{row.reason_label}</span> : row.values[column.key] == null ? "未提供" : column.key === "return_date" ? <span title={String(row.values[column.key])}>{new Date(String(row.values[column.key])).toLocaleString("zh-CN", { timeZone: value.provenance.reporting_timezone, hour12: false })}</span> : String(row.values[column.key])}</td>)}<td>{row.version_id}</td><td>{row.source_key_id}</td></tr>)}</tbody></Table></div>}
      <div className={css.row}><SalesIconButton label="上一页记录" icon={<ChevronLeft />} disabled={cursor.page === 1} onClick={() => setCursor({ page: cursor.page - 1, snapshot: value.snapshot })} /><span>第 {value.page} 页 · 本页 {value.observations.length} 条{value.has_more ? "" : " · 已到末页"}</span><SalesIconButton label="下一页记录" icon={<ChevronRight />} disabled={!value.has_more} onClick={() => setCursor({ page: cursor.page + 1, snapshot: value.snapshot })} /><SalesIconButton label="第一页记录" icon={<ChevronsLeft />} disabled={cursor.page === 1} onClick={first} /></div>
      <Dialog open={audit} onOpenChange={setAudit} title="记录来源与异常" size="large" contentClassName={css.reportDialog}><div className={css.audit}><p>站点 {value.site_code} · 来源范围 {value.report_source_scope_id} · {value.provenance.reporting_timezone}</p><p>{query.from} ～ {query.to} · {value.provenance.return_basis === "event_date" ? "退货事件日期" : "退货报表日期"} · {value.provenance.fact_basis === "current" ? "当前事实" : "目录快照"}</p><p>目录 v{value.provenance.catalog_version} · 去重快照 {value.provenance.return_dedup_snapshot_id} · 读取时间 {value.provenance.consistent_as_of}</p><p>未映射SKU {value.unmapped_sku_count} 个；平台身份状态 {value.platform_identity_state}。这里只列已归属且有效去重的记录，未匹配、排除或去重待核记录不会混入。</p><p>缺报日期：{missing.map(day => day.report_date).join("、") || "所选报表日期内未发现缺报"}。退货事件日期的完整性不能由报表齐全推定。</p><p>明细与总览分别按各自读取时点取当前来源，不承诺跨请求原子快照；分页发现来源变化会停止。订单号、买家备注和金额字段不开放。</p><div className={css.scroll}><Table aria-label="日报发布版本"><thead><tr><th>日期</th><th>类型</th><th>发布版本</th><th>状态</th></tr></thead><tbody>{value.source_report_coverage.days.map(day => <tr key={`${day.report_type}:${day.report_date}`}><td>{day.report_date}</td><td>{day.report_type === "business_report" ? "销售" : "退货"}</td><td>{day.published_version_id ?? "—"}</td><td>{day.report_status === "published" ? "已发布" : "缺报"}</td></tr>)}</tbody></Table></div><Checkbox label="更多源字段" checked={more} onChange={event => setMore(event.target.checked)} /></div></Dialog>
    </>}
  </section>;
}
