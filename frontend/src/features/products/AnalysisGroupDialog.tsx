import { Button, Dialog, LinkButton, StatusBadge, StatusMessage, Table } from "../../design-system";
import { analysisGroups } from "./analysisGroups";
import type { SalesAnalysis } from "./salesAnalysisApi";
import css from "./SalesAnalysisPanel.module.css";

export function AnalysisGroupDialog({ value, groupKey, onClose, onSelectSku, analysisUrl, reportUrl }: {
  value: SalesAnalysis; groupKey?: string; onClose: () => void; onSelectSku?: (id: string) => void; analysisUrl?: string; reportUrl?: string;
}) {
  const group = analysisGroups(value).find(item => item.key === groupKey);
  const daily = new URLSearchParams({ from: value.summary.from_date, to: value.summary.to_date, return_basis: value.provenance.return_basis, fact_basis: "current", report_type: "return_report" });
  group?.skuIds.forEach(id => daily.append("sku_ids", id));
  return <Dialog open={groupKey !== undefined} onOpenChange={open => { if (!open) onClose(); }} title="分组退货原因与规格" size="large">
    <div className={css.rules}>{!group ? <StatusMessage kind="warning" title="分组已不在当前结果中">关闭后重新选择当前范围的颜色、尺码或 SKU。</StatusMessage> : <>
      <div className={css.heading}><h3>{group.label} · {group.returns === null ? "数量未知" : `已观察退货 ${group.returns.toLocaleString("zh-CN")} 件`}</h3>{group.partial && <StatusBadge label="部分资料" tone="warn" />}</div>
      <p>{value.summary.from_date} ～ {value.summary.to_date} · {value.dimension === "color" ? "当前颜色，跨尺码" : value.dimension === "size" ? "当前尺码，跨颜色" : "当前SKU"} · {value.provenance.return_basis === "report_date" ? "报表日期" : "退货事件日期"}</p>
      {group.returns !== null && group.reasons.reduce((n, r) => n + r.quantity, 0) !== group.returns && <StatusMessage kind="warning" title="原因件数尚未核对一致">请结合当前数量与来源重新核对。</StatusMessage>}
      {group.reasons.length ? <div className={css.scroll}><Table aria-label="分组退货原因"><thead><tr><th>原因</th><th>件数</th><th>占已观察退货</th><th>原始代码</th></tr></thead><tbody>{group.reasons.map(reason => <tr key={JSON.stringify(reason.code)}><th>{reason.label}</th><td>{reason.quantity}</td><td>{reason.share_of_observed_returns === null ? "—" : `${(Number(reason.share_of_observed_returns) * 100).toFixed(1)}%`}</td><td>{reason.code ?? "未填写"}</td></tr>)}</tbody></Table></div> : <p>{group.returns === 0 ? "已观察退货 0 件" : "暂无已观察原因；未知不等于零。"}</p>}
      <h3>实际规格 · {group.skuIds.length} 个 SKU</h3><div className={css.skuChoices}>{group.skuIds.map(id => { const sku = value.variants.find(item => item.sku_id === id); return <Button key={id} variant="quiet" disabled={!onSelectSku} onClick={() => onSelectSku?.(id)}>{sku ? `${sku.standard_color} · ${sku.standard_size}` : `SKU ${id}`}</Button>; })}</div>
      {group.skuIds.length > 0 && group.skuIds.length <= 50 ? <LinkButton to={`/products/daily?${daily}`} state={{ analysisUrl, reportUrl }}>查看该组退货日报</LinkButton> : group.skuIds.length > 50 && <p>超过50个SKU，请先选择具体规格查看日报。</p>}
    </>}</div>
  </Dialog>;
}
