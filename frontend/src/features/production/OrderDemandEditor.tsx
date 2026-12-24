import { useEffect, useState } from "react";
import { requestApi } from "../../api/client";
import { Button, Checkbox, FormField, Input, SearchSelect, StatusMessage } from "../../design-system";
import { businessStoreBoundary } from "../../api/businessStore";
import type { StoreChoice } from "../../app/useStoreSelection";
import type { DirectoryPage } from "./directoryTypes";
import type { StoreDemand, Sku } from "./types";
import { useLoad } from "./useProductionApi";
import css from "./OrderDemandEditor.module.css";

function DemandDestination({ demand, change }: { demand: StoreDemand; change: (value: StoreDemand) => void }) {
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState<{ key: string; value?: DirectoryPage; error?: string }>();
  const key = `${demand.store_id}:${page}`;
  useEffect(() => {
    if (!demand.store_id) return;
    const controller = new AbortController();
    void requestApi<DirectoryPage>(`/api/production/warehouses?type=FBA&status=ACTIVE&page=${page}`, { signal: controller.signal, headers: { "X-Store-Id": demand.store_id } })
      .then(value => { if (!controller.signal.aborted) setLoaded({ key, value }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setLoaded({ key, error: error instanceof Error ? error.message : "目的仓读取失败" }); });
    return () => controller.abort();
  }, [key, page, demand.store_id]);
  const result = loaded?.key === key ? loaded : undefined;
  return <><FormField label="该店计划FBA（可后续确定）"><select value={demand.destination_id ?? ""} onChange={event => change({ ...demand, destination_id: event.target.value || null })}>
    <option value="">发货前确定</option>
    {demand.destination_id && !result?.value?.items.some(item => item.id === demand.destination_id) && <option value={demand.destination_id}>已选目的仓 {demand.destination_id}</option>}
    {result?.value?.items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
  </select></FormField>{result?.error && <StatusMessage kind="warning" title="该店目的仓尚未读到">{result.error}</StatusMessage>}
    {page > 1 && <Button variant="quiet" onClick={() => setPage(value => value - 1)}>上一页目的仓</Button>}
    {result?.value && page * 50 < result.value.total && <Button variant="quiet" onClick={() => setPage(value => value + 1)}>下一页目的仓</Button>}
  </>;
}

export function OrderDemandEditor({ enabled, locked, retained, lines, skus, toggle, change }: {
  enabled: boolean; locked: boolean; retained: boolean;
  lines: { sku_id: string; expected_units: string; store_demands?: StoreDemand[] }[];
  skus: Sku[]; toggle: (value: boolean, defaultStore?: string) => void;
  change: (index: number, demands: StoreDemand[]) => void;
}) {
  const stores = useLoad<{ items: StoreChoice[] }>("/api/stores");
  const currentStore = businessStoreBoundary().storeId?.toString();
  return <section className={css.demandSection} data-enabled={enabled || undefined} aria-label="同单店铺需求">
    <div className={css.toggle}>
      <Checkbox label="同单多店需求" description={enabled ? "各店使用独立SKU下单，共同生产入库，分店发货。" : "将不同店铺的商品合在一张工厂订单中。"} checked={enabled} disabled={locked || retained || (!enabled && (stores.value?.items.length ?? 0) < 2)} onChange={event => toggle(event.target.checked, currentStore)} />
    </div>
    {stores.error && <StatusMessage kind="warning" title="店铺权限读取失败">{stores.error}</StatusMessage>}
    {enabled && <div className={css.demandLines}>{lines.map((line, index) => {
      const demands = line.store_demands ?? [];
      const complete = demands.length > 0 && demands.every(item => /^[1-9][0-9]*$/.test(item.expected_units));
      const total = complete ? demands.reduce((sum, item) => sum + BigInt(item.expected_units), 0n).toString() : "待填写";
      const replace = (at: number, value: StoreDemand) => change(index, demands.map((item, position) => position === at ? value : item));
      return <fieldset key={index} disabled={locked} className={css.demandLine}><legend>{skus.find(sku => sku.sku_id === line.sku_id)?.label ?? `产品${index + 1}`}</legend>
        <div className={css.quantities}><span>本行需求 <strong>{line.expected_units ? `${line.expected_units} 件` : "待填写"}</strong></span><span>已明确 <strong>{complete ? `${total} 件` : "待填写"}</strong></span></div>
        {demands.map((demand, position) => <div key={position} className={css.demandFields}>
          <FormField label="需求店铺" required><SearchSelect aria-label={`产品${index + 1}需求店铺${position + 1}`} required value={demand.store_id} onValueChange={value => replace(position, { ...demand, store_id: value, destination_id: null })}><option value="">选择店铺</option>{stores.value?.items.filter(store => skus.find(s=>s.sku_id===line.sku_id)?.store_id ? String(store.store_id) === skus.find(s=>s.sku_id===line.sku_id)?.store_id : String(store.store_id) === demand.store_id).map(store => <option key={store.store_id} value={String(store.store_id)}>{store.display_name}</option>)}</SearchSelect></FormField>
          <FormField label="需求数量（件）" required><Input aria-label={`产品${index + 1}店铺${position + 1}需求数量`} required inputMode="numeric" pattern="[1-9][0-9]*" value={demand.expected_units} onChange={event => replace(position, { ...demand, expected_units: event.target.value })} /></FormField>
          <DemandDestination demand={demand} change={value => replace(position, value)} />
          <Button variant="quiet" onClick={() => change(index, demands.filter((_, at) => at !== position))}>移除本店需求</Button>
        </div>)}
        {demands.length === 0 && <Button variant="secondary" disabled={!skus.find(s=>s.sku_id===line.sku_id)?.store_id} onClick={() => change(index, [{ store_id: skus.find(s=>s.sku_id===line.sku_id)?.store_id ?? "", expected_units:line.expected_units }])}>确认本行所属店铺</Button>}
      </fieldset>;
    })}</div>}
  </section>;
}
