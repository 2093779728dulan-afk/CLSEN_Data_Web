import type { ReactNode } from "react";
import { Button, Table } from "../../design-system";
import { chainNextStage, chainNotices, chainTrace, focusedChainGroup, known, quantity, type ChainGroup } from "./productionTrace";
import type { Document, Sku } from "./types";
import type { TransitItem } from "./WarehouseTransit";
import styles from "./ChainRecordList.module.css";

export const chainRecordPageSize = 10;
const units = (value: string | null | undefined) => known(value) ? `${quantity(value)} 件` : "待核";

function RecordPages({ label, total, page, onPage }: { label: string; total: number; page: number; onPage: (page: number) => void }) {
  const pages = Math.ceil(total / chainRecordPageSize);
  return pages > 1 && <nav className={styles.paging} aria-label={`${label}分页`}>
    <span>共 {total} 条</span>
    <Button variant="quiet" disabled={page <= 1} onClick={() => onPage(page - 1)}>上一页</Button>
    <span aria-current="page">第 {page} 页，共 {pages} 页</span>
    <Button variant="quiet" disabled={page >= pages} onClick={() => onPage(page + 1)}>下一页</Button>
  </nav>;
}

export function ChainRecordList({ group, scope, catalog, focusedOrder, orderPage, batchPage, selectedBatch, onOrderPage, onBatchPage, onOrder, onGroup, onBatch, orderActions }: {
  group: ChainGroup; scope: string; catalog: Sku[]; focusedOrder?: string; selectedBatch?: string;
  orderPage: number; batchPage: number; onOrderPage: (page: number) => void; onBatchPage: (page: number) => void;
  onOrder: (order: Document, trigger: HTMLButtonElement) => void; onGroup: (trigger: HTMLButtonElement) => void; onBatch: (batch: TransitItem, trigger: HTMLButtonElement) => void;
  orderActions: (order: Document) => ReactNode;
}) {
  const selected = group.orders.find(order => order.id === focusedOrder);
  const batches = focusedChainGroup(group, selected?.id).shipments;
  const orders = group.orders.slice((orderPage - 1) * chainRecordPageSize, orderPage * chainRecordPageSize);
  const visibleBatches = batches.slice((batchPage - 1) * chainRecordPageSize, batchPage * chainRecordPageSize);
  return <div className={styles.records}>
    {!!group.orders.length && <section aria-label="本组订单列表" className={styles.section}>
      <header><h3>订单 <span>{group.orders.length} 笔</span></h3>{selected && <div className={styles.focus}><span>当前查看 {selected.business_number || selected.system_number}</span><Button variant="quiet" onClick={event => onGroup(event.currentTarget)}>返回整组</Button></div>}</header>
      <Table className={styles.table} aria-label="同路径订单列表"><thead><tr><th>订单</th><th>日期</th><th>款号</th><th>需求</th><th>当前待办</th><th>办理</th></tr></thead><tbody>{orders.map(order => {
        const graph = chainTrace(group, scope, order.id, catalog);
        const next = chainNextStage(graph, chainNotices(focusedChainGroup(group, order.id)));
        const stage = graph.nodes.find(node => node.stage === next.stage);
        return <tr key={order.id} data-selected={order.id === selected?.id || undefined}>
          <th scope="row" data-label="订单"><strong title={order.business_number || order.system_number}>{order.business_number || order.system_number}</strong></th>
          <td data-label="日期">{order.business_date || "未登记"}</td>
          <td data-label="款号">{graph.nodes.find(node => node.stage === "order")?.styleCodes?.join("、") || "待核"}</td>
          <td data-label="需求">{units(order.expected_units)}</td>
          <td data-label="当前待办"><span className={styles.stage} data-tone={stage?.tone}>{next.label}</span></td>
          <td data-label="办理"><div className={styles.actions}><Button variant="quiet" aria-label={`查看订单 ${order.business_number || order.system_number} 链路`} aria-pressed={selected?.id === order.id} onClick={event => onOrder(order, event.currentTarget)}>查看链路</Button>{orderActions(order)}</div></td>
        </tr>;
      })}</tbody></Table>
      <RecordPages label="本组订单" total={group.orders.length} page={orderPage} onPage={onOrderPage}/>
    </section>}
    {!!batches.length && <section aria-label="本组出货批次" className={styles.section}>
      <header><h3>{selected ? "本单关联出货" : "出货批次"} <span>{batches.length} 批</span></h3><span>整批事实分别查看，不重复累计订单</span></header>
      <Table className={styles.table} aria-label="出货批次列表"><thead><tr><th>出货单</th><th>目的仓</th><th>已发</th><th>实收</th><th>待收</th><th>办理</th></tr></thead><tbody>{visibleBatches.map(batch => <tr key={batch.id} data-selected={batch.id === selectedBatch || undefined}>
        <th scope="row" data-label="出货单"><strong title={batch.business_number || batch.system_number}>{batch.business_number || batch.system_number}</strong></th>
        <td data-label="目的仓">{batch.destination_name || "待登记"}</td>
        <td data-label="已发">{units(batch.shipped_units)}</td><td data-label="实收">{units(batch.received_units)}</td><td data-label="待收">{units(batch.unreceived_units)}</td>
        <td data-label="办理"><Button variant="quiet" aria-label={`查看出货 ${batch.business_number || batch.system_number}`} onClick={event => onBatch(batch, event.currentTarget)}>查看批次</Button></td>
      </tr>)}</tbody></Table>
      <RecordPages label="本组出货" total={batches.length} page={batchPage} onPage={onBatchPage}/>
    </section>}
  </div>;
}
