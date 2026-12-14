import { useEffect, useId, useRef, useState } from "react";
import { ChartLine, Table2 } from "lucide-react";
import { ApiRequestError } from "../../api/client";
import { Button, Dialog, StatusMessage, Table, Tooltip } from "../../design-system";
import { SalesIconLink } from "./SalesIconAction";
import { readReportRanking, type ReportRanking, type SalesReport } from "./salesReportsApi";
import { returnRatioHint, returnRatioLabel } from "./salesReportPresentation";
import css from "./SalesReports.module.css";

type Item = ReportRanking["items"][number];
type Reason = { code: string | null; label: string };

export function ReturnReasonsSummary({ reasons }: { reasons: Item["return_reasons"] }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const [first, ...rest] = [...reasons].sort((a, b) => b.quantity - a.quantity);
  if (!first) return <>无退货</>;
  return <div className={css.returnReasonsSummary}><div className={css.reasonSummaryLine}>
    <span>{first.label}</span><strong>{first.quantity.toLocaleString("zh-CN")}件</strong>
    {rest.length > 0 && <Button variant="quiet" className={css.reasonSummaryToggle} aria-expanded={open} aria-controls={detailsId} aria-label={open ? "收起其他退货原因" : `查看其他${rest.length}项退货原因`} onClick={() => setOpen(value => !value)}>{open ? "收起" : `+${rest.length}`}</Button>}
  </div>{rest.length > 0 && <ul id={detailsId} hidden={!open} className={css.reasonSummaryDetails}>{rest.map(item => <li key={JSON.stringify(item.code)}><span>{item.label}</span><strong>{item.quantity.toLocaleString("zh-CN")}件</strong></li>)}</ul>}</div>;
}

export function SalesReturnRankingDialog({ value, reason, metric = "returns", page, onPageChange, onClose, onRefresh, analysisTo, dailyTo, reportUrl }: {
  value: SalesReport; reason?: Reason; metric?: "returns" | "units"; page: number; onPageChange: (page: number) => void;
  onClose: () => void; onRefresh?: () => void; reportUrl: string;
  analysisTo: (item: Item) => string; dailyTo: (item: Item) => string;
}) {
  const snapshot = useRef<string>(undefined);
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; value: ReportRanking }>();
  const [error, setError] = useState<{ key: string; status?: number; message: string }>();
  // Refreshing a bookmarked later page first obtains the current selection's cursor.
  const key = JSON.stringify([value.source_reference, reason, metric, page, retry]);
  useEffect(() => {
    const controller = new AbortController();
    const readPage = page > 1 && !snapshot.current ? 1 : page;
    void readReportRanking({ ...value.query, expected_source: value.source_reference, expected_snapshot: snapshot.current,
      ranking_by: reason ? "reason" : metric, reason_code: reason?.code, page: readPage, page_size: 25 }, controller.signal)
      .then(result => { if (!controller.signal.aborted) {
        snapshot.current = result.snapshot;
        if (result.page !== page) setRetry(n => n + 1);
        else setLoaded({ key, value: result });
        setError(undefined);
      } })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError({ key, status: failure instanceof ApiRequestError ? failure.status : undefined,
        message: failure instanceof ApiRequestError && failure.status === 409 ? "来源已变化，请刷新报告。" : failure instanceof ApiRequestError && [401, 403].includes(failure.status) ? "当前授权不可用，请重新登录或恢复权限。" : "完整排行读取失败，请重试。" }); });
    return () => controller.abort();
  }, [key, value, reason, metric, page]);
  const failure = error?.key === key ? error : undefined;
  const result = !failure && loaded?.key === key && loaded.value.page === page ? loaded.value : undefined;
  const move = (next: number) => onPageChange(next);
  const showRatio = !reason && value.query.include_return_sales_ratio;
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }} title={reason ? `${reason.label} · 完整排行` : metric === "units" ? "销量完整排行" : "退货完整排行"} size="large" contentClassName={css.reportDialog}>
    <div className={css.completeRanking}>
      {failure ? <StatusMessage kind="danger" title="排行未读取">{failure.message}{failure.status === 409 ? onRefresh && <Button onClick={onRefresh}>刷新报告</Button> : ![401, 403].includes(failure.status ?? 0) && <Button onClick={() => setRetry(n => n + 1)}>重新读取</Button>}</StatusMessage> : !result ? <p role="status">正在读取完整排行…</p> : <>
        <div className={`${css.rankingTableScroll} ${css.compactRankingActions}`}><Table aria-label={metric === "units" ? "完整销量排行" : "完整退货排行"}><thead><tr><th>款式 / SKU</th><th><Tooltip content="已观察数量，含真实零值；星号表示部分数据。"><span tabIndex={0}>{reason ? "该原因（件）" : metric === "units" ? "销量（件）" : "退货（件）"}</span></Tooltip></th>{showRatio && <th>同期退销比</th>}<th>{reason || metric === "units" ? "退货合计（件）" : "主要原因"}</th><th>查看</th></tr></thead><tbody>{result.items.map(item => <tr key={item.entity_id}>
          <th>{item.style_code}{item.sku_id && <span className={css.rankingSku}>{item.standard_color} / {item.standard_size}</span>}</th>
          <td className={css.rankingQuantity}>{item.quantity.toLocaleString("zh-CN")}{item.is_partial && <span title="部分数据" aria-label="部分数据"> *</span>}</td>
          {showRatio && <td><Tooltip content={returnRatioHint(item.return_sales_ratio)}><span tabIndex={0}>{returnRatioLabel(item.return_sales_ratio)}{item.return_sales_ratio?.value != null && item.return_sales_ratio.is_partial ? "*" : ""}</span></Tooltip></td>}
          <td>{reason || metric === "units" ? item.total_returns == null ? "—" : item.total_returns.toLocaleString("zh-CN") : <ReturnReasonsSummary reasons={item.return_reasons} />}</td>
          <td><div className={css.rankingRowActions}><SalesIconLink variant="quiet" to={analysisTo(item)} state={{ reportUrl }} label={`查看 ${item.style_code}${item.sku_id ? ` ${item.standard_color} / ${item.standard_size}` : ""} 颜色 / 尺码分析`} icon={<ChartLine />} /><SalesIconLink variant="quiet" to={dailyTo(item)} state={{ reportUrl }} label={`查看 ${item.style_code}${item.sku_id ? ` ${item.standard_color} / ${item.standard_size}` : ""} 日报`} icon={<Table2 />} /></div></td>
        </tr>)}</tbody></Table></div>
        {!result.items.length && <p>当前范围暂无可排行对象。</p>}
        <div className={css.rankingPager}><span>第 {result.page} / {Math.max(1, Math.ceil(result.total_items / result.page_size))} 页 · 共 {result.total_items} {value.query.dimension === "sku" ? "个 SKU" : "款"}</span><div><Button disabled={result.page <= 1} onClick={() => move(page - 1)}>上一页</Button><Button disabled={!result.has_more} onClick={() => move(result.next_page!)}>下一页</Button></div></div>
      </>}
    </div>
  </Dialog>;
}
