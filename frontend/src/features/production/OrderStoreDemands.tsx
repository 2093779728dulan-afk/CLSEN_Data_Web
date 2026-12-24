import { useState } from "react";
import { Button, FormField, Input, StatusMessage, Table } from "../../design-system";
import type { StoreChoice } from "../../app/useStoreSelection";
import { useCommand, useLoad } from "./useProductionApi";
import type { Document } from "./types";
import { units } from "./types";
import css from "./OrderWorkbench.module.css";

export function OrderStoreDemands({ order, canWrite, saved }: { order: Document; canWrite: boolean; saved: (value: Document) => void }) {
  const stores = useLoad<{ items: StoreChoice[] }>("/api/stores", 0, order.store_attribution === "MIXED");
  const [reason, setReason] = useState("");
  const command = useCommand<Document>(saved);
  if (order.store_attribution !== "MIXED") return null;
  const manage = canWrite && order.order_view === "factory" && order.status === "CONFIRMED";
  return <section className={css.orderFormSection} aria-label="本单分店需求">
    <StatusMessage kind="info" title={order.order_view === "factory" ? "工厂整单 · 分店需求" : "当前店铺需求"}>{order.order_view === "factory" ? "各店需求合计为整单需求。生产与共同实收各记一次。" : "这里只列本店需求。共同生产、实收未按店分配，不作为本店独占数量。"}</StatusMessage>
    {manage && <FormField label="需求关闭或恢复原因"><Input value={reason} onChange={event => setReason(event.target.value)} maxLength={2000} /></FormField>}
    <Table aria-label="分店需求数量"><thead><tr><th>SKU</th><th>店铺</th><th>需求</th><th>实际已发</th><th>跟进</th>{manage && <th>操作</th>}</tr></thead><tbody>{order.lines?.flatMap(line => line.store_demands?.map(demand => <tr key={demand.id ?? `${line.id}:${demand.store_id}`}><th>{line.sku_label}</th><td>{stores.value?.items.find(store => String(store.store_id) === demand.store_id)?.display_name ?? demand.store_id}</td><td>{units(demand.expected_units)}</td><td>{units(demand.actual_units)}</td><td>{demand.tracking_state === "CLOSED" ? "已关闭" : "跟进中"}</td>{manage && <td><Button variant="quiet" disabled={!reason.trim() || command.busy || command.unknown} onClick={() => command.submit(`/api/production/orders/${order.id}/${demand.tracking_state === "CLOSED" ? "reopen-tracking" : "close-tracking"}`, { expected_revision: order.revision, line_ids: [line.id], store_demand_ids: [demand.id], reason })}>{demand.tracking_state === "CLOSED" ? "恢复本店需求" : "关闭本店剩余需求"}</Button></td>}</tr>) ?? [])}</tbody></Table>
    {command.feedback}
  </section>;
}
