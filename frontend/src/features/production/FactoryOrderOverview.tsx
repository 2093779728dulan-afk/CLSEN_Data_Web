import { businessStoreUrl } from "../../api/businessStore";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronUp, Plus, Search, X } from "lucide-react";
import { Button, Input, LinkButton, Pagination, StatusMessage, Table } from "../../design-system";
import { OrderCompletionAction } from "./OrderCompletionAction";
import { OrderProgressDialog } from "./OrderProgressDialog";
import { knownOrderSum, receiptSuggestion, orderProductName, orderOverviewUrl } from "./orderProgress";
import { statusName, units, type Document, type DocumentPage, type OrderLine, type Sku } from "./types";
import type { WarehouseScope } from "./WorkbenchFields";
import styles from "./FactoryOrderOverview.module.css";

export function FactoryOrderOverview({ data, error, loading, catalog, scopes, canWrite, query, setQuery, appliedQuery, change, filters, tools, notice, retry, saved, search, blocked, onCreate, createTrigger, noticeAction, pendingReceipts }: {
  data?: DocumentPage; error?: string; loading: boolean; catalog: Sku[]; scopes: WarehouseScope[]; canWrite: boolean;
  query: string; setQuery: (query: string) => void; appliedQuery: string; change: (values: Record<string, string>, id?: string, replace?: boolean) => void;
  onCreate: () => void; createTrigger: RefObject<HTMLButtonElement | null>; noticeAction?: ReactNode; pendingReceipts?: ReactNode;
  filters: ReactNode; tools: ReactNode; notice: string; retry: () => void; saved: () => void; search: URLSearchParams; blocked: boolean;
}) {
  const [composing, setComposing] = useState(false);
  const creating = search.get("new") === "1";
  const returnTo = orderOverviewUrl(search);
  const receiptQuery = new URLSearchParams({return_to:returnTo});
  if (search.get("factory")) receiptQuery.set("factory", search.get("factory")!);
  const shipmentUrl = `/production/shipments/intake?${new URLSearchParams({return_to:returnTo})}`;
  const progress = search.get("progress") === "completed" ? "completed" : search.get("progress") === "all" ? "all" : "active";
  const latestChange = useRef(change); latestChange.current = change;
  useEffect(() => {
    if (creating || composing || query.trim() === appliedQuery) return;
    const timer = window.setTimeout(() => latestChange.current({q:query.trim(),page:"1",new:"",edit:""},"",true),300);
    return () => window.clearTimeout(timer);
  },[query,appliedQuery,composing,creating]);
  const compactOrders = new Set((search.get("compact_orders") || "").split(",").filter(Boolean));
  const allCompact = !!data?.items.length && data.items.every(order => compactOrders.has(order.id));
  function toggleCompact(id?: string) {
    const next = new Set((data?.items || []).filter(order => compactOrders.has(order.id)).map(order => order.id));
    if (id) { if (next.has(id)) next.delete(id); else next.add(id); }
    else { next.clear(); if (!allCompact) for (const order of data?.items || []) next.add(order.id); }
    change({ compact_orders: [...next].join(",") }, "", true);
  }
  const menuTriggers = useRef(new Map<string, HTMLButtonElement>());
  const [editor, setEditor] = useState<{ order: Document; line?: string; trigger: HTMLElement }>();
  const actionOrder = data?.items.find(order => order.id === search.get("action_order"));
  const groups = new Map<string, Document[]>();
  for (const order of data?.items || []) { const id = order.factory_id || "unknown"; groups.set(id, [...(groups.get(id) || []), order]); }
  const orderUrl = (order: Document, tab = "progress") => { const next = new URLSearchParams(search); next.set("tab", tab); return `/production/orders/${order.id}?${next}`; };
  return <section className={styles.workspace} aria-label="工厂订单跟进总览">
    <header className={`ui-page-header ${styles.header}`}><div className={styles.title}><h1>订单跟进</h1>{data && <span className={styles.count}>{data.total} 单</span>}</div><div className={styles.actions}><Button variant="quiet" disabled={!data?.items.length} onClick={() => toggleCompact()}>{allCompact ? "全部展开" : "全部缩小"}</Button>{canWrite && <LinkButton variant="secondary" to={`/production/orders/receipts/new?${receiptQuery}`}>批量入库</LinkButton>}{canWrite && <LinkButton variant="secondary" to={shipmentUrl}>仓库出货</LinkButton>}{tools}{canWrite && <Button ref={createTrigger} variant="primary" icon={<Plus size={16}/>} onClick={onCreate}>下单</Button>}</div></header>
    <div className={styles.statusTabs} role="group" aria-label="生产完成状态">{[{value:"active",label:"进行中"},{value:"completed",label:"已完成"},{value:"all",label:"全部"}].map(choice => <Button key={choice.value} variant="quiet" aria-pressed={progress === choice.value} onClick={() => change({progress:choice.value === "active" ? "" : choice.value,page:"1",action_order:""},"")}>{choice.label}{data?.progress_counts && <span>{data.progress_counts[choice.value as keyof NonNullable<DocumentPage["progress_counts"]>]}</span>}</Button>)}</div>
    <div className={styles.filters}><form className={styles.search} onSubmit={event => { event.preventDefault(); if (!composing) change({ q: query.trim(), page: "1", new: "", edit: "" }, "",true); }}><Search size={18} aria-hidden="true"/><Input aria-label="搜索工厂、订单或SKU" type="search" placeholder="搜索款号、订单号或工厂" value={query} onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} onChange={event => setQuery(event.target.value)} />{query && <Button variant="quiet" aria-label="清除搜索" icon={<X size={16}/>} onClick={() => {setQuery("");change({q:"",page:"1"},"",true);}}/>}</form>{filters}</div>
    {pendingReceipts}
    {actionOrder && <section className={styles.orderActions} aria-label="订单统一操作"><div className={styles.selectedOrder}><span>已选择</span><strong title={actionOrder.business_number || actionOrder.system_number}>{actionOrder.business_number || actionOrder.system_number}</strong></div><div className={styles.actions}>{canWrite && actionOrder.status === "CONFIRMED" && !blocked && <LinkButton variant="secondary" to={orderUrl(actionOrder, "receive")}>入库</LinkButton>}<LinkButton variant="secondary" to={`/production/overview?overview_view=flow&trace_kind=order&trace_id=${actionOrder.id}`} state={{ordersReturn:`/production/orders?${search}`}}>查看链路</LinkButton><LinkButton variant="secondary" to={orderUrl(actionOrder, "history")}>操作记录</LinkButton><LinkButton variant="secondary" reloadDocument to={businessStoreUrl(`/api/production/orders/${actionOrder.id}/table`)}>导出下单表</LinkButton><Button variant="quiet" aria-label="清除订单选择" icon={<X size={16}/>} onClick={() => change({action_order:""},"",true)}/></div></section>}
    {data && search.get("action_order") && !actionOrder && <StatusMessage kind="info" title="所选订单不在当前结果中" action={<Button variant="quiet" onClick={() => change({action_order:""},"",true)}>清除订单选择</Button>}>请重新选择订单。</StatusMessage>}
    {notice && <StatusMessage kind="success" title={notice} action={noticeAction} />}
    {error && <StatusMessage kind="danger" title="订单进度读取失败" action={<Button onClick={retry}>重试读取订单</Button>}>{error}{data && " 当前显示上次读取的内容，更新前请重新读取。"}</StatusMessage>}
    {loading && <p role="status">正在读取订单进度…</p>}
    {data && <>
      {[...groups].map(([factory, orders]) => <section key={factory} className={styles.factory} aria-label={`${orders[0]?.factory_name || "工厂未登记"}订单`}><h2>{orders[0]?.factory_name || "工厂未登记"}</h2>{orders.map(order => {
        const all = order.lines || [];
        const compact = compactOrders.has(order.id);
        const q = appliedQuery.toLocaleLowerCase();
        const wholeOrder = !q || [order.business_number, order.system_number, order.factory_name].some(value => value?.toLocaleLowerCase().includes(q));
        const lines = wholeOrder ? all : all.filter(line => [orderProductName(line, catalog), line.sku_label, catalog.find(sku => sku.sku_id === line.sku_id)?.style_code].some(value => value?.toLocaleLowerCase().includes(q)));
        const shared = order.shared_production === true;
        const planned = shared || order.lines === undefined ? null : knownOrderSum(all.map(line => line.planned_production_units ?? line.expected_units));
        const produced = knownOrderSum(all.map(line => line.produced_units));
        const orderLabel = order.business_number || order.system_number;
        const stateLabel = order.status !== "CONFIRMED" ? statusName[order.status] : order.production_completion_state === "COMPLETED" ? "已完成" : order.production_completion_ready ? "待确认完成" : order.tracking_state === "CLOSED" ? "跟进已关闭" : "进行中";
        return <article key={order.id} className={styles.order} data-compact={compact || undefined} data-selected={actionOrder?.id === order.id || undefined} aria-label={`订单 ${order.business_number || order.system_number}`}>
          <header className={styles.orderHeader}><div className={styles.orderIdentity}><input type="radio" name="overview-order" aria-label={`选择订单 ${order.business_number || order.system_number}`} checked={actionOrder?.id === order.id} disabled={loading} onChange={() => change({action_order:order.id},"",true)}/><div><h3><Link to={orderUrl(order)} title={order.business_number || order.system_number}>{order.business_number || order.system_number}</Link><small>{order.store_attribution === "UNASSIGNED" ? "未归属加工 · " : ""}{stateLabel}</small></h3><p><time>{order.business_date || "日期未登记"}</time> · {all.length}个规格 · {scopes.find(scope => scope.warehouse_id === order.receipt_warehouse_id && scope.owner_id === order.receipt_owner_id)?.warehouse_name || "入库仓库未登记"}{order.destination ? ` → ${order.destination}` : ""}</p></div></div><div className={`${styles.actions} ${styles.cardActions}`}><Button variant="quiet" title={compact ? "展开规格" : "收起明细"} icon={compact ? <ChevronDown size={16}/> : <ChevronUp size={16}/>} aria-label={`${compact ? "展开" : "缩小"}订单 ${orderLabel}`} aria-expanded={!compact} aria-controls={`order-progress-${order.id}`} onClick={() => toggleCompact(order.id)}>{compact ? "展开" : "收起"}</Button><OrderCompletionAction order={order} canWrite={canWrite && order.can_manage_order !== false} blocked={blocked} saved={() => saved()} reload={retry} menu={{ label: `订单操作 ${orderLabel}`, triggerRef: node => { if (node) menuTriggers.current.set(order.id, node); else menuTriggers.current.delete(order.id); }, items: [
            ...(canWrite && order.can_manage_order !== false && order.status === "CONFIRMED" && all.some(line => line.tracking_state !== "CLOSED") ? [{ id: "progress", label: "更新生产进度", disabled: blocked, onSelect: () => { const trigger = menuTriggers.current.get(order.id); if (trigger) setEditor({ order, trigger }); } }] : []),
            ...(canWrite && order.can_manage_order !== false && order.status === "CONFIRMED" ? [{ id: "receipt", label: "入库", href: orderUrl(order, "receive"), disabled: blocked }] : []),
            { id: "detail", label: "订单详情", href: orderUrl(order) },
            { id: "history", label: "操作记录", href: orderUrl(order, "history") },
            { id: "export", label: "导出下单表", href: `/api/production/orders/${order.id}/table`, reloadDocument: true },
          ] }}/></div></header>
          {!compact && <p className={styles.totals}>计划生产{planned == null ? "未登记完整" : `${units(planned)}件`} · 已生产{produced == null ? "未登记完整" : `${units(produced)}件`} · 已入库{units(order.received_units)}件</p>}
          {!wholeOrder && <p className={styles.note}>当前显示匹配商品的{lines.length}个规格，全单共{all.length}个；全单合计计划{planned == null ? "待核" : units(planned)}、生产{produced == null ? "待核" : units(produced)}、入库{units(order.received_units)}。<Link to={orderUrl(order)}>查看完整订单</Link></p>}
          <div className={styles.orderBody} id={`order-progress-${order.id}`}>{order.lines === undefined ? <StatusMessage kind="warning" title="产品明细暂不可用">请从订单详情核对，不将缺失明细计作0。</StatusMessage> : compact ? <OrderStyleSummary shared={shared} lines={lines} catalog={catalog} label={order.business_number || order.system_number} /> : <Table aria-label={`${order.business_number || order.system_number}逐产品进度`} className={styles.progressTable}><thead><tr><th>商品规格</th><th>计划生产</th><th>已生产</th><th>已入库</th><th>待入库</th><th>生产状态</th></tr></thead><tbody>{lines.map(line => <tr key={line.id}><th scope="row">{orderProductName(line, catalog)}{line.tracking_state === "CLOSED" && <small>跟进已关闭</small>}</th><td data-label="计划生产">{shared ? "\u672a\u6309\u5e97\u5206\u914d" : units(line.planned_production_units ?? line.expected_units)}</td><td data-label="已生产">{canWrite && order.can_manage_order !== false && !blocked && order.status === "CONFIRMED" && line.tracking_state !== "CLOSED" ? <Button variant="quiet" aria-label={`更新 ${orderProductName(line, catalog)} 生产进度`} onClick={event => setEditor({ order, line: line.id, trigger: event.currentTarget })}>{line.produced_units == null ? "未登记" : units(line.produced_units)}</Button> : line.produced_units == null ? "未登记" : units(line.produced_units)}</td><td data-label="已入库">{units(line.received_units)}</td><td data-label="待入库">{receiptSuggestion(line)===undefined?"待核":receiptSuggestion(line)!<0n?"数量待核":units(receiptSuggestion(line)!.toString())}</td><td data-label="生产状态" data-empty={!line.production_status || undefined}>{line.production_status || ""}</td></tr>)}</tbody></Table>}</div>

        </article>;
      })}</section>)}
      {!data.items.length && <p className={styles.empty}>{progress === "active" ? "没有匹配的订单。可切换到已完成或全部查看。" : "没有匹配的订单，请调整筛选或切换完成状态。"}</p>}
      <Pagination itemLabel="订单" page={data.page} totalItems={data.total} totalPages={Math.max(1, Math.ceil(data.total / (data.page_size || 20)))} onPageChange={page => change({ page: String(page) }, "")} />
    </>}
    {editor && <OrderProgressDialog readBlocked={blocked} order={editor.order} catalog={catalog} focusLine={editor.line} returnFocus={editor.trigger} close={() => setEditor(undefined)} saved={() => { setEditor(undefined); saved(); }} />}
  </section>;
}

function OrderStyleSummary({ lines, catalog, label, shared }: { shared: boolean; lines: OrderLine[]; catalog: Sku[]; label: string }) {
  const skus = new Map(catalog.map(sku => [sku.sku_id, sku]));
  const groups = new Map<string, { label: string; lines: OrderLine[] }>();
  for (const line of lines) {
    const sku = skus.get(line.sku_id);
    const key = sku?.style_id ? `style:${sku.style_id}` : `sku:${line.sku_id}`;
    const group = groups.get(key) || { label: sku?.style_code || orderProductName(line, catalog), lines: [] };
    group.lines.push(line); groups.set(key, group);
  }
  const fact = (value: string | null) => value === null ? "未登记" : units(value);
  return <Table aria-label={`${label}款号汇总`} className={styles.compactTable}><thead><tr><th>款号</th><th>计划生产</th><th>已生产</th><th>已入库</th><th>待入库</th></tr></thead><tbody>{[...groups].map(([key, group]) => {
    const pending = group.lines.map(receiptSuggestion);
    const remaining = pending.every(value => value !== undefined && value >= 0n) ? pending.reduce<bigint>((sum, value) => sum + value!, 0n) : undefined;
    const statuses = [...new Set(group.lines.map(line => line.production_status).filter(Boolean))];
    return <tr key={key}><th scope="row">{group.label}<small>{group.lines.length}个规格{statuses.length ? ` · ${statuses.join(" / ")}` : ""}</small></th><td data-label="计划生产">{shared ? "\u672a\u6309\u5e97\u5206\u914d" : fact(knownOrderSum(group.lines.map(line => line.planned_production_units ?? line.expected_units)))}</td><td data-label="已生产">{fact(knownOrderSum(group.lines.map(line => line.produced_units)))}</td><td data-label="已入库">{fact(knownOrderSum(group.lines.map(line => line.received_units)))}</td><td data-label="待入库">{remaining === undefined ? "待核" : units(remaining.toString())}</td></tr>;
  })}</tbody></Table>;
}
