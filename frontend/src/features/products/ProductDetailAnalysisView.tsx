import { ArrowLeft, Check, RefreshCw, Table2 } from "lucide-react";
import { Button, FormField, Input, LinkButton, Select, Skeleton, StatusMessage } from "../../design-system";
import { catalogNameDisplay } from "../catalog/catalogTypes";
import { AnalyticsErrorState } from "./AnalyticsErrorState";
import type { AnalyticsFailure } from "./analyticsError";
import { SalesAnalysisPanel } from "./SalesAnalysisPanel";
import { SalesIconButton, SalesIconLink } from "./SalesIconAction";
import type { AnalysisQuery, SalesAnalysis } from "./salesAnalysisApi";
import css from "./ProductDetailAnalysisView.module.css";

type Props = {
  styleId: string; today: string; listTarget: string; focusId?: string; reportUrl?: string;
  query: AnalysisQuery; skuOptions: SalesAnalysis["variants"]; response?: SalesAnalysis; failure?: AnalyticsFailure; loading: boolean;
  onUpdate: (change: Partial<NonNullable<AnalysisQuery>>) => void; onRetry: () => void;
  backLabel?: string; groupKey?: string; analysisUrl?: string; onSelectGroup?: (key?: string) => void; onSelectSku?: (id: string) => void;
};
export function ProductDetailAnalysisView({ styleId, today, listTarget, focusId, reportUrl, query, skuOptions, response, failure, loading, onUpdate, onRetry, backLabel = "经营数据核对", groupKey, analysisUrl, onSelectGroup, onSelectSku }: Props) {
  const daily = new URLSearchParams({ from: query?.from ?? today, to: query?.to ?? today, return_basis: query?.return_basis ?? "event_date", fact_basis: "current", report_type: "return_report", ...(query?.sku_id ? { sku_ids: query.sku_id } : { style_ids: styleId }) });
  return <main className={css.workspace} id="main-content">
    <nav className={css["analytics-breadcrumb"]} aria-label="面包屑"><LinkButton icon={<ArrowLeft />} state={{ restoreFocus: focusId, ...(reportUrl ? { reportUrl } : {}) }} to={listTarget}>{backLabel}</LinkButton><span>/</span><span>款式核对</span></nav>
    <header className={css["product-detail__header"]}><div><h1>{response ? catalogNameDisplay(response.style.standard_name) : "款式数据核对"}</h1>
      {response && <p>款号 {response.style.style_code} · {response.style.sku_count} SKU · {response.style.color_count} 色 · {response.style.size_count} 码</p>}
      </div><div className={css["trend-filter-row"]}><SalesIconButton label="刷新经营数据" icon={<RefreshCw />} onClick={onRetry} disabled={loading} /><SalesIconLink label="查看退货日报" icon={<Table2 />} to={`/products/daily?${daily}`} state={{ analysisUrl, reportUrl, groupReturnUrl: backLabel === "返回分组分析" ? listTarget : undefined }} />{response?.permissions.can_manage_catalog && <LinkButton to={`/catalog/unmatched?from=${query?.from}&to=${query?.to}&return_basis=${query?.return_basis}&return_to=${encodeURIComponent(`/products/${styleId}?${new URLSearchParams(Object.entries(query ?? {}).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]))}`)}`}>核对待归属来源</LinkButton>}</div></header>
    <form className={css["trend-filter-panel"]} aria-label="款式数据范围" onSubmit={event => {
      event.preventDefault(); const form = new FormData(event.currentTarget);
      const from = form.get("from"); const to = form.get("to");
      if (typeof from === "string" && typeof to === "string") onUpdate({ from, to });
    }} key={`${query?.from}:${query?.to}`}>
      <div className={css["trend-filter-row"]}>
        <FormField label="开始日期"><Input type="date" name="from" defaultValue={query?.from} max={query?.to} required /></FormField>
        <FormField label="结束日期"><Input type="date" name="to" defaultValue={query?.to} min={query?.from} max={today} required /></FormField>
        <FormField label="退货口径"><Select value={query?.return_basis} onChange={event => onUpdate({ return_basis: event.target.value as "event_date" | "report_date" })}><option value="event_date">事件日期</option><option value="report_date">报表日期</option></Select></FormField>
        <Button variant="primary" type="submit" icon={<Check />}>应用范围</Button>
      </div>
    <div className={`${css["trend-filter-row"]} ${css.scopeRow}`}>
      <FormField label="分析范围"><Select value={query?.sku_id ?? ""} onChange={event => onUpdate({ sku_id: event.target.value || undefined })}><option value="">款式全部 SKU</option>{query?.sku_id && !skuOptions.some(item => item.sku_id === query.sku_id) && <option value={query.sku_id}>SKU ID {query.sku_id}</option>}{skuOptions.map(variant => <option key={variant.sku_id} value={variant.sku_id}>{variant.standard_color} · {variant.standard_size}</option>)}</Select></FormField>
      <FormField label="趋势分组"><Select value={query?.grain ?? "week"} onChange={event => onUpdate({ grain: event.target.value as "day" | "week" | "month" | "quarter" | "year" })}><option value="week">按周</option><option value="month">按月</option><option value="quarter">按季</option><option value="year">按年</option><option value="day">按日</option></Select></FormField>
      <FormField label="拆分维度"><Select value={query?.dimension ?? "total"} onChange={event => onUpdate({ dimension: event.target.value as "total" | "color" | "size" | "sku" })}><option value="total">款式合计</option><option value="color">按颜色</option><option value="size">按尺码</option><option value="sku">按具体 SKU</option></Select></FormField>
    </div>{query?.dimension === "size" && <p className={css["trend-scope-note"]}>按尺码跨颜色汇总；指定颜色＋尺码请选择具体 SKU。</p>}</form>
    {failure && <AnalyticsErrorState title="经营数据读取失败" failure={failure} onRetry={onRetry} />}
    {loading && !response && <section aria-busy="true" aria-label="正在读取经营数据"><Skeleton lines={3} /></section>}
    {response && <>
      {response.platform_identity_review?.state === "pending" && <StatusMessage kind="warning" title="平台身份核对">{typeof response.platform_identity_review.message === "string" ? response.platform_identity_review.message : "请结合站点待核清单判断关联完整性。"}</StatusMessage>}
      <SalesAnalysisPanel key={`${styleId}:${response.snapshot}`} styleId={styleId} query={query} value={response} refreshing={loading} groupKey={groupKey} onSelectGroup={onSelectGroup} onSelectSku={onSelectSku} analysisUrl={analysisUrl} reportUrl={reportUrl} />
    </>}
  </main>;
}
