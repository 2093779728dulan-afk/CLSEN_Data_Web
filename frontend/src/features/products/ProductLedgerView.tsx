import { SalesIconButton } from "./SalesIconAction";
import { Eraser, FileSearch, Search, Shirt } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Checkbox, Dialog, EmptyState, FormField, Input, Pagination, Select, Skeleton, StatusMessage, Table } from "../../design-system";
import { AnalyticsErrorState } from "./AnalyticsErrorState";
import type { AnalyticsFailure } from "./analyticsError";
import { ProductIdentityCell } from "./ProductIdentityCell";
import { CoverageReconciliation } from "./CoverageReconciliation";
import type { CatalogCategory } from "../catalog/catalogApi";
import type { StyleLedgerResponse } from "./productAnalyticsTypes";
import type { ProductLedgerView as LedgerFilters } from "./productLedgerState";
import { SalesCenterHeader } from "./SalesCenterHeader";
import css from "./ProductLedgerView.module.css";

type Props = {
  today: string;
  view: LedgerFilters;
  canonical: string;
  categories: CatalogCategory[];
  draft: { from: string; to: string; search: string };
  response?: StyleLedgerResponse;
  failure?: AnalyticsFailure;
  loading: boolean;
  refreshing: boolean;
  showNames: boolean;
  setupContent?: ReactNode;
  recordsContent?: ReactNode;
  returnAction?: ReactNode;
  onDraftChange: (change: Partial<Props["draft"]>) => void;
  onShowNamesChange: (show: boolean) => void;
  onSubmit: (event: FormEvent) => void;
  onUpdate: (change: Partial<LedgerFilters>) => void;
  onRetry: () => void;
};
export function ProductLedgerView({ today, view, canonical, categories, draft, response, failure, loading, refreshing, showNames, setupContent, recordsContent, returnAction, onDraftChange, onShowNamesChange, onSubmit, onUpdate, onRetry }: Props) {
  const [auditOpen, setAuditOpen] = useState(false);
  const [locatorOpen, setLocatorOpen] = useState(Boolean(view.search || view.category_id));
  const selectedCategory = categories.find(item => item.category_id === view.category_id);
  const rootCategory = selectedCategory?.parent_category_id ?? view.category_id;
  const pageCount = response ? Math.max(1, Math.ceil(response.total_rows / response.page_size)) : 1;
  function recordTarget(id: string) {
    const next = new URLSearchParams(canonical);
    for (const key of ["style_ids", "sku_ids", "search", "category_id"]) next.delete(key);
    next.set("style_ids", id);
    return `/products/daily?${next}`;
  }
  return <main className={css.workspace} id="main-content">
    <SalesCenterHeader title="经营数据核对" actions={returnAction} />
    <form aria-label="产品总表筛选" className={css.filters} onSubmit={onSubmit}>
      <FormField label="开始日期" required><Input max={today} onChange={event => onDraftChange({ from: event.target.value })} required type="date" value={draft.from} /></FormField>
      <FormField label="结束日期" required><Input min={draft.from} max={today} onChange={event => onDraftChange({ to: event.target.value })} required type="date" value={draft.to} /></FormField>
      <FormField label="退货日期"><Select onChange={event => onUpdate({ return_basis: event.target.value as LedgerFilters["return_basis"] })} value={view.return_basis}><option value="event_date">事件日期</option><option value="report_date">报表日期</option></Select></FormField>
      <FormField label="事实版本"><Select onChange={event => onUpdate({ fact_basis: event.target.value as LedgerFilters["fact_basis"] })} value={view.fact_basis}><option value="current">当前事实</option><option value="catalog_snapshot">目录快照</option></Select></FormField>
      <div className={css.locatorFilters}><SalesIconButton label="应用筛选" icon={<Search />} variant="primary" type="submit" />
      <SalesIconButton label="查找款式" icon={<Shirt />} onClick={() => setLocatorOpen(true)} />
      <SalesIconButton label="数据核对" icon={<FileSearch />} disabled={!response} onClick={() => setAuditOpen(true)} /></div>
    </form>
    {(view.style_ids?.length || view.sku_ids?.length) ? <div className={css.selection}><span>{view.style_ids?.length ? `${view.style_ids.length} 款` : ""}{view.sku_ids?.length ? `${view.style_ids?.length ? " · " : ""}${view.sku_ids.length} 个指定 SKU` : ""}</span><SalesIconButton label="清除对象筛选" icon={<Eraser />} variant="quiet" onClick={() => onUpdate({ style_ids: undefined, sku_ids: undefined })} /></div> : null}
    {loading && !response && <section role="status" aria-label="正在读取数据范围"><Skeleton lines={2} /></section>}
    {failure && <AnalyticsErrorState title="产品总表读取失败" failure={failure} onRetry={onRetry} />}
    {failure?.setup && setupContent}
    {response && <>{recordsContent}{!recordsContent && !loading && response.coverage.business.published_days === 0 && response.coverage.returns.published_days === 0 && <EmptyState title="所选日期没有已发布报表" description="缺失数据不代表销量为零。" />}</>}
    <Dialog open={locatorOpen} onOpenChange={setLocatorOpen} title="查找款式" size="large">
      <div className={css.audit}><form className={css.locatorFilters} onSubmit={onSubmit}>
        <FormField label="主分类"><Select aria-label="筛选主分类" value={rootCategory ?? ""} onChange={event => onUpdate({ category_id: Number(event.target.value) || null })}><option value="">全部分类</option>{categories.filter(item => !item.parent_category_id).map(item => <option key={item.category_id} value={item.category_id}>{item.display_name}</option>)}</Select></FormField>
        {rootCategory && <FormField label="细分类"><Select aria-label="筛选细分类" value={selectedCategory?.parent_category_id ? view.category_id ?? "" : ""} onChange={event => onUpdate({ category_id: Number(event.target.value) || rootCategory })}><option value="">全部细分类</option>{categories.filter(item => item.parent_category_id === rootCategory).map(item => <option key={item.category_id} value={item.category_id}>{item.display_name}</option>)}</Select></FormField>}
        <FormField label="款号或标准名称"><Input maxLength={100} placeholder="输入款号或标准名称" value={draft.search} onChange={event => onDraftChange({ search: event.target.value })} /></FormField><SalesIconButton label="查找" icon={<Search />} type="submit" />
        <Checkbox checked={showNames} onChange={event => onShowNamesChange(event.target.checked)} label="显示商品名称" />
      </form>
      {failure && <AnalyticsErrorState title="产品总表读取失败" failure={failure} onRetry={onRetry} />}
      {response && <><div className={css.sectionHeading}><span>{response.total_rows} 个款式</span><div className={css.locatorFilters}><Select aria-label="款式排序" value={view.sort === "standard_name" ? "standard_name" : "style_code"} onChange={event => onUpdate({ sort: event.target.value as LedgerFilters["sort"], direction: "asc" })}><option value="style_code">款号</option><option value="standard_name">标准名称</option></Select><Select aria-label="每页" value={view.page_size} onChange={event => onUpdate({ page_size: Number(event.target.value) })}><option value="25">25</option><option value="50">50</option><option value="100">100</option></Select></div></div>
      <div className={css.tableRegion}><Table aria-label="稳定款式目录" inert={refreshing} aria-busy={refreshing}><thead><tr><th>款号</th><th>实际变体</th><th>最近发布</th><th>查看</th></tr></thead><tbody>{response.rows.map(row => <tr id={`style-${row.style_id}`} key={row.style_id}>
        <th><ProductIdentityCell row={row} showName={showNames} ledgerUrl={`?${canonical}`} detailLabel="查看日报记录" detailUrl={recordTarget(row.style_id)} /></th><td>{row.sku_count} SKU · {row.color_count} 色 · {row.size_count} 码</td><td>{row.latest_report_date ?? "无发布"}</td><td><Button variant="quiet" onClick={() => { onUpdate({ style_ids: [row.style_id], sku_ids: undefined, search: "", category_id: null }); setLocatorOpen(false); }} title={view.sku_ids?.length ? "清除指定SKU，改查此款全部SKU" : "筛选此款的日报记录"}>{view.sku_ids?.length ? "改查整款" : "筛选此款"}</Button></td>
      </tr>)}</tbody></Table></div>{!response.rows.length && <EmptyState title="没有匹配的款式" description="调整分类或名称，或者清除对象筛选。" />}<Pagination itemLabel="款式" loading={loading} onPageChange={page => onUpdate({ page })} page={response.page} totalItems={response.total_rows} totalPages={pageCount} /></>}
      </div>
    </Dialog>
    <Dialog open={auditOpen} onOpenChange={setAuditOpen} title="日报数据核对" size="large"><div className={css.audit}>
      {response && <><p>目录 v{response.provenance.catalog_version} · {response.provenance.fact_basis === "current" ? "当前事实" : "目录快照"} · {response.provenance.reporting_timezone}</p><p>以下为站点来源核对，不随款式／SKU缩小。</p>{response.platform_identity_review && <StatusMessage kind={response.platform_identity_review.state === "pending" ? "warning" : "info"} title="平台身份核对">{response.platform_identity_review.message}</StatusMessage>}<CoverageReconciliation coverage={response.coverage} reconciliation={response.reconciliation} from={view.from} to={view.to} returnBasis={view.return_basis} canManageCatalog={response.permissions.can_manage_catalog} /></>}
    </div></Dialog>
  </main>;
}
