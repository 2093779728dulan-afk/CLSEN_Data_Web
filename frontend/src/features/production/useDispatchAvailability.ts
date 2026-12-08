import { useEffect, useState, useSyncExternalStore } from "react";
import { requestApi } from "../../api/client";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import type { Source } from "./types";

export type DispatchBalance = { sku_id:string; warehouse_id:string; owner_id:string; state:string; dispatch_allowed_units:string|null; on_hand_units:string|null; free_available_units:string|null; own_reserved_units?:string|null; held_units?:string|null; qualified_units?:string|null; pending_units?:string|null; defective_units?:string|null; unassessed_units?:string|null; missing?:string };
export type DispatchFact = { value?:DispatchBalance; current:boolean; error?:string };
export const DISPATCH_BATCH_SIZE = 50;
const MAX_ORDER_LINES = 200;
const BATCH_TIMEOUT_MS = 20_000;
const EMPTY_FACTS:Record<string,DispatchFact> = {};

export function useDispatchAvailability(sources:Source[], warehouse:string, owner:string, refresh:number) {
  const { generation, productionReads, registerSensitivePurge } = useAuthzGeneration();
  const revision = useSyncExternalStore(productionReads.subscribe, productionReads.version);
  const selections = new Map<string, Set<string>>();
  for (const source of sources) {
    if (!source.sku_id || source.fulfillment_mode === "PRODUCTION_DIRECT") continue;
    const ids = selections.get(source.sku_id) ?? new Set<string>();
    for (const allocation of source.allocations) if (allocation.order_line_id) ids.add(allocation.order_line_id);
    selections.set(source.sku_id, ids);
  }
  // Quantity edits do not change the read. Scope, allocations and refresh do.
  const selection = JSON.stringify([...selections].sort(([a],[b])=>a.localeCompare(b)).map(([sku_id,ids])=>({sku_id,order_line_ids:[...ids].sort()})));
  const key = JSON.stringify([productionReads.boundary, generation, revision, refresh, warehouse, owner, selection]);
  const [result,setResult] = useState<{key:string; facts:Record<string,DispatchFact>}>();
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const unsubscribe = registerSensitivePurge(() => { active=false;controller.abort();setResult(undefined); });
    const items = JSON.parse(selection) as {sku_id:string;order_line_ids:string[]}[];
    const facts:Record<string,DispatchFact> = {};
    const publish = () => { if (active) setResult({key,facts:{...facts}}); };
    publish();
    async function read() {
      if (!items.length || !warehouse || !owner) return;
      try {
        if (items.some(item=>item.order_line_ids.length>MAX_ORDER_LINES)) throw new Error("单个商品关联订单明细超过200项，请分批办理。");
        // One in-flight batch per editor, bounded by both SKU and line counts.
        for (let offset=0; offset<items.length;) {
          const batch:typeof items=[];
          let lineCount=0;
          while (offset<items.length && batch.length<DISPATCH_BATCH_SIZE && lineCount+items[offset]!.order_line_ids.length<=MAX_ORDER_LINES) {
            const item=items[offset++]!;batch.push(item);lineCount+=item.order_line_ids.length;
          }
          const timeout=setTimeout(()=>controller.abort(),BATCH_TIMEOUT_MS);
          let response:{items:DispatchBalance[]};
          try {
            response=await requestApi<{items:DispatchBalance[]}>("/api/production/inventory/availability-batch",{
              method:"POST",headers:{"Content-Type":"application/json"},
              body:JSON.stringify({warehouse_id:warehouse,owner_id:owner,items:batch}),signal:controller.signal,
            });
          } finally { clearTimeout(timeout); }
          if (!active) return;
          if (controller.signal.aborted) throw new Error("aborted");
          if (!Array.isArray(response.items) || response.items.length!==batch.length || new Set(response.items.map(item=>item.sku_id)).size!==batch.length || response.items.some(item=>item.warehouse_id!==warehouse || item.owner_id!==owner || !batch.some(selected=>selected.sku_id===item.sku_id))) throw new Error("库存核对结果与当前选择不一致，请重新读取。");
          for (const value of response.items) facts[value.sku_id]={value,current:true};
          publish();
        }
      } catch (reason) {
        if (!active) return;
        const error=controller.signal.aborted?"库存核对超时，请刷新可发量后再继续。":reason instanceof Error?reason.message:"库存核对失败，请重新读取。";
        for (const item of items) facts[item.sku_id]={current:false,error};
        publish();
      }
    }
    void read();
    return () => { active=false;controller.abort();unsubscribe(); };
  },[key,selection,warehouse,owner,registerSensitivePurge]);
  return result?.key===key ? result.facts : EMPTY_FACTS;
}
