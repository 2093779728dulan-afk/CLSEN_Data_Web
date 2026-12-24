import { SalesIconButton } from "./SalesIconAction";
import { ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { requestApi } from "../../api/client";
import { workspaceStoreSearch } from "../../api/businessStore";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { FormField, Input, StatusMessage, Table } from "../../design-system";
import { SalesCenterHeader } from "./SalesCenterHeader";
import type { SalesAvailability } from "./salesReportsApi";
import css from "./SalesReports.module.css";

export function SalesAvailabilityPage({ today }: { today: string }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const from = params.get("from") ?? `${today.slice(0, 7)}-01`;
  const to = params.get("to") ?? today;
  const { generation } = useAuthzGeneration();
  const key = `${generation}:${from}:${to}`;
  const [loaded, setLoaded] = useState<{ key: string; value: SalesAvailability }>();
  const [error, setError] = useState<{ key: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState<{ key: string; number: number; snapshot: string }>();
  const number = page?.key === key ? page.number : 1;
  const snapshot = page?.key === key ? page.snapshot : undefined;
  const requestKey = `${key}:${number}:${retry}`;
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ from, to, page: String(number), page_size: "60" });
    if (snapshot) query.set("expected_snapshot", snapshot);
    void requestApi<SalesAvailability>(`/api/dashboard/sales-availability?${query}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setLoaded({ key: requestKey, value }); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError({ key: requestKey, message: reason instanceof Error ? reason.message : "供数目录读取失败" }); });
    return () => controller.abort();
  }, [from, to, number, snapshot, requestKey]);
  const value = loaded?.key === requestKey ? loaded.value : undefined;
  return <main id="main-content" className={css.page}>
    <SalesCenterHeader title="实际供数范围" />
    <p className={css.muted}>查看当前站点已发布日报的日期与缺口。目录可读不代表数量资料完整。</p>
    <form className={css.row} onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); setPage(undefined); setParams(workspaceStoreSearch(new URLSearchParams({ from: form.get("from") as string, to: form.get("to") as string })), { state: location.state as unknown }); }}>
      <FormField label="开始日期"><Input name="from" type="date" required defaultValue={from} key={`from:${from}`} max={today} /></FormField>
      <FormField label="结束日期"><Input name="to" type="date" required defaultValue={to} key={`to:${to}`} max={today} /></FormField>
      <SalesIconButton label="查询供数范围" icon={<Search />} type="submit" />
      <SalesIconButton label="重新读取" icon={<RefreshCw />} onClick={() => { setPage(undefined); setRetry(n => n + 1); }} />
    </form>
    {error?.key === requestKey && <StatusMessage kind="danger" title="供数目录读取失败">{error.message}</StatusMessage>}
    {!value && error?.key !== requestKey && <p role="status">正在读取已发布日期…</p>}
    {value && <>
      <p>站点 {value.site_code} · 时区 {value.reporting_timezone} · 查询时间 {value.queried_at}</p>
      <StatusMessage kind={value.readiness.prerequisites_present && value.source_scope_state === "confirmed" ? "info" : "warning"} title="数量读取前置">来源范围：{{ confirmed: "已明确", missing: "未设置", ambiguous: "多处来源待确认" }[value.source_scope_state]}；已批准目录：{value.readiness.catalog_approved ? "有" : "无"}；退货去重快照：{value.readiness.return_snapshot_present ? "有" : "无"}。前置未齐时仍可核对日期，不能据此补造数量。</StatusMessage>
      <div className={css.grid}>{(["business_report", "return_report"] as const).map(kind => <section className={css.card} key={kind}><h2>{kind === "business_report" ? "销售日报" : "退货日报"}</h2><p>最早：{value.source_availability[kind]!.first_published_date ?? "未发布"}</p><p>最新：{value.source_availability[kind]!.latest_published_date ?? "未发布"}</p><p>本次 {value.source_availability[kind]!.published_days_in_selection} / {value.total_days} 天有报表</p></section>)}</div>
      <div className={css.scroll}><Table aria-label="供数日期覆盖"><thead><tr><th>日期</th><th>销售日报版本</th><th>退货日报版本</th></tr></thead><tbody>{value.days.map(day => <tr key={day.date}><th>{day.date}</th>{(["business_report", "return_report"] as const).map(kind => <td key={kind}>{day[kind] ? `v${day[kind].version_id} / 发布修订${day[kind].publication_revision}` : "缺报（不是0）"}</td>)}</tr>)}</tbody></Table></div>
      <div className={css.row}><span>第 {value.page} 页，共 {value.total_days} 天</span>{value.page > 1 && <SalesIconButton label="上一页" icon={<ChevronLeft />} onClick={() => setPage({ key, number: value.page - 1, snapshot: value.snapshot })} />}{value.has_more && <SalesIconButton label="下一页" icon={<ChevronRight />} onClick={() => setPage({ key, number: value.next_page!, snapshot: value.snapshot })} />}</div>
      <p>退货事件完整性须以数量报告为准。缺报不补零；数据更新导致版本变化时，从第一页重新读取。</p>
    </>}
  </main>;
}
