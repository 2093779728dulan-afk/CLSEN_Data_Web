import { useEffect, useState } from "react";
import { ChartLine } from "lucide-react";
import { ApiRequestError, requestApi } from "../../api/client";
import type { components } from "../../api/generated";
import { Button, Dialog, StatusMessage, Table, Tooltip } from "../../design-system";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import type { SalesReport } from "./salesReportsApi";
import css from "./SalesReports.module.css";
import { SalesIconLink } from "./SalesIconAction";

type Query = components["schemas"]["ReturnCommentsQuery"];
type Result = components["schemas"]["ReturnCommentsResponse"];
type Item = components["schemas"]["CommentItem"];

function readReturnComments(query: Partial<Query>, signal?: AbortSignal) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value == null) continue;
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, String(item));
  }
  return requestApi<Result>(`/api/dashboard/return-comments?${params}`, { signal });
}

export function ReturnCommentsDialog({ value, focused, reasonCode, onClose, reportUrl, analysisTo }: {
  value: SalesReport; focused?: SalesReport["entities"][number]; reasonCode?: string | null;
  onClose: () => void; reportUrl?: string; analysisTo?: (item: Item) => string;
}) {
  const current = value.periods.find(p => p.window.period_id === value.current_period_id)!;
  const { generation } = useAuthzGeneration();
  const base: Partial<Query> = {
    from_date: current.window.from_date, to_date: current.window.to_date,
    style_ids: focused ? focused.sku_id ? [] : [focused.style_id] : value.query.style_ids ?? [],
    sku_ids: focused?.sku_id ? [focused.sku_id] : focused ? [] : value.query.sku_ids ?? [],
    return_basis: value.query.return_basis, dimension: value.query.dimension,
    include_inactive: value.query.include_inactive, filter_reason: reasonCode !== undefined,
    reason_code: reasonCode, page_size: 10,
  };
  const scopeLabel = focused ? `${focused.style_code}${focused.sku_id ? ` · ${focused.standard_color}/${focused.standard_size}` : ""}` : "当前报告范围";
  const reasonLabel = reasonCode === undefined ? "" : ` · 原因：${current.facts?.return_reasons.find(item => item.code === reasonCode)?.label ?? (reasonCode || "未说明原因")}`;
  return <ReturnCommentsReader key={JSON.stringify([base, generation])} base={base} scopeLabel={scopeLabel + reasonLabel} onClose={onClose} reportUrl={reportUrl} analysisTo={analysisTo} />;
}

function ReturnCommentsReader({ base, scopeLabel, onClose, reportUrl, analysisTo }: { base: Partial<Query>; scopeLabel: string; onClose: () => void; reportUrl?: string; analysisTo?: (item: Item) => string }) {
  const [selection, setSelection] = useState<Partial<Query>>({ view: "summary" });
  const [retry, setRetry] = useState(0);
  const [summary, setSummary] = useState<Result>();
  const [previews, setPreviews] = useState<Result>();
  const [detail, setDetail] = useState<Item>();
  const [detailReads, setDetailReads] = useState(0);
  const [previewReads, setPreviewReads] = useState(0);
  const [loaded, setLoaded] = useState<string>();
  const [error, setError] = useState<{ message: string; restart: boolean; denied: boolean }>();
  const requestKey = JSON.stringify({ ...base, ...selection });
  const queryKey = JSON.stringify([requestKey, retry]);
  useEffect(() => {
    const controller = new AbortController();
    const query = JSON.parse(requestKey) as Partial<Query>;
    if (query.view === "detail") setDetailReads(n => n + 1);
    if (query.view === "previews") setPreviewReads(n => n + 1);
    void readReturnComments(query, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.query.view === "summary") setSummary(result);
      else if (result.query.view === "previews") { setPreviews(result);setDetail(undefined); }
      else setDetail(result.items?.[0]);
      setLoaded(queryKey);setError(undefined);
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      const status = failure instanceof ApiRequestError ? failure.status : undefined;
      setError({ restart: status === 409, denied: status === 401 || status === 403,
        message: status === 409 ? "来源或范围已变化，请重新读取概况。" : status === 401 || status === 403 ? "当前账号没有备注正文读取权限，或登录已失效。" : "备注读取失败，请重试。" });
      setLoaded(queryKey);
    });
    return () => controller.abort();
  }, [queryKey, requestKey]);
  const busy = loaded !== queryKey;
  const restart = () => { setSummary(undefined);setPreviews(undefined);setDetail(undefined);setSelection({ view: "summary" });setDetailReads(0);setPreviewReads(0);setRetry(n => n + 1); };
  const readDetail = (item: Item, offset = 0) => {
    if (!summary || busy || detailReads >= 5) return;
    setSelection({ view: "detail", source_key_id: item.source_key_id, text_offset: offset, expected_snapshot: summary.snapshot });
  };
  const showPage = (page = 1, offset = 0) => {
    if (!summary || busy || previewReads >= 3) return;
    setSelection({ view: "previews", page, offset, expected_snapshot: summary.snapshot });
  };
  const counts = summary?.summary;
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }} title="买家退货备注" size="large" contentClassName={css.reportDialog}>
    <div className={css.commentReader}>
      <div className={css.commentScope}><strong>{scopeLabel}</strong><span>{base.from_date} ～ {base.to_date}</span><span>{base.return_basis === "report_date" ? "报表日期" : "事件日期"}</span></div>
      {busy && <p role="status">正在读取备注{selection.view === "summary" ? "概况" : ""}…</p>}
      {error ? <StatusMessage kind="danger" title="备注未读取">{error.message}{!error.denied && <Button disabled={busy || !error.restart && (selection.view === "detail" && detailReads >= 5 || selection.view === "previews" && previewReads >= 3)} onClick={error.restart ? restart : () => setRetry(n => n + 1)}>{error.restart ? "重新读取概况" : "重新读取备注"}</Button>}{(selection.view === "detail" && detailReads >= 5 || selection.view === "previews" && previewReads >= 3) && <p>本次读取额度已用完，请说明已读范围或缩小筛选后重新查看。</p>}</StatusMessage> : summary && <>
        {counts && <div className={css.commentCounts}><div><span>有备注</span><strong>{counts.with_comment_records} 条</strong><span>对应 {counts.with_comment_units} 件退货</span></div><div><span>无备注</span><strong>{counts.without_comment_records} 条</strong><span>有效退货记录共 {counts.valid_records} 条</span></div></div>}
        {(summary.missing_return_dates.length > 0 || summary.unmapped_sku_count > 0 || summary.query.return_basis === "event_date" || summary.platform_identity_state === "pending") && <p className={css.commentQuality}>{summary.missing_return_dates.length > 0 && `缺报 ${summary.missing_return_dates.length} 天 · `}{summary.unmapped_sku_count > 0 && `${summary.unmapped_sku_count} 个SKU未映射 · `}{summary.platform_identity_state === "pending" && "平台身份待核 · "}仅含有效去重且已归属的记录{summary.query.return_basis === "event_date" ? "；事件日期退货尚非最终完整结果" : ""}。</p>}
        {!summary.can_read_text ? <p>当前账号可查看备注覆盖，正文需管理员或数据管理员权限。</p> : <>
          <div className={css.row}><Button disabled={busy || previewReads >= 3 || !counts?.with_comment_records} onClick={() => showPage()}>查看备注预览</Button><Tooltip content="按来源行升序读取，不代表全部买家意见。最多3次预览、5次正文或分段读取，失败尝试也计数；文本仅做邮箱/电话/订单号模式遮蔽，仍须核对其他个人信息。"><span tabIndex={0}>按需读取说明</span></Tooltip></div>
          {previews && <>
            <div className={css.rankingTableScroll}><Table aria-label="买家退货备注预览"><thead><tr><th>款式 / 颜色 / 尺码</th><th>退货原因</th><th>买家备注预览</th><th>查看</th></tr></thead><tbody>{(previews.items ?? []).map(item => <tr key={item.source_key_id}><th>{item.style_code}<span className={css.rankingSku}>{item.standard_color} / {item.standard_size}</span></th><td>{item.reason_label}<span className={css.rankingSku}>{item.quantity} 件 · {item.report_date}</span></td><td className={css.commentText}>{item.text}{item.text_truncated && <span className={css.badge}>已截短</span>}</td><td><div className={css.rankingRowActions}>{reportUrl && analysisTo && <SalesIconLink variant="quiet" label={`查看 ${item.style_code} ${item.standard_color} / ${item.standard_size} 分析`} icon={<ChartLine />} to={analysisTo(item)} state={{ reportUrl }} />}<Button variant="quiet" disabled={busy || detailReads >= 5} onClick={() => readDetail(item)}>读取正文</Button></div></td></tr>)}</tbody></Table></div>
            {!previews.items?.length && <p>当前筛选没有非空备注；不能据此推断退货原因。</p>}
            <div className={css.rankingPager}><span>已读取第 {previews.query.page} 页 · 每页最多10条</span><Button disabled={busy || previewReads >= 3 || previews.next_page == null} onClick={() => showPage(previews.next_page!, previews.next_offset!)}>下一页备注</Button></div>
            {(previews.budget_exhausted || previewReads >= 3 && previews.has_more) && <p>仍有备注未读取，已达到本次3次预览额度。请缩小款式、SKU、原因或期间后继续核对。</p>}
          </>}
          {detail && <section className={css.commentDetail} aria-label="买家退货备注正文"><div className={css.row}><strong>{detail.style_code} · {detail.standard_color} / {detail.standard_size}</strong><span>{detail.reason_label}</span></div><p className={css.commentText}>{detail.text}</p><div className={css.row}><span>{detail.text_offset + 1}～{detail.text_offset + detail.text.length} / {detail.total_chars} 字符</span>{detail.next_text_offset != null && <Button disabled={busy || detailReads >= 5} onClick={() => readDetail(detail, detail.next_text_offset!)}>继续读取正文</Button>}</div><p className={css.muted}>来源行 {detail.source_key_id} · 发布版本 {detail.version_id} · {detail.report_date}</p></section>}
          {detailReads >= 5 && <p>已达到本次5次正文读取额度，以上仅为已读取内容。</p>}
        </>}
      </>}
    </div>
  </Dialog>;
}
