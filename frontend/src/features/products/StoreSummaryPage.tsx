import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { requestApi } from "../../api/client";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import type { StoreChoice } from "../../app/useStoreSelection";
import { Button, Checkbox, FormField, Input, StatusMessage, Table } from "../../design-system";
import { SalesCenterHeader } from "./SalesCenterHeader";
import type { SalesReport } from "./salesReportsApi";
import css from "./SalesReports.module.css";

type Metric = "units" | "returns";
type Total = { observed_value: number | null; stores_with_value: number; selected_stores: number; is_partial: boolean; source_completeness: string };
type StoreReport = {
  store_id: string; store_name: string; state: string; reason: string | null;
  report_source_scope_id: number | null; period: SalesReport["periods"][number] | null;
  provenance: SalesReport["provenance"] | null; snapshot: string | null;
  source_reference: string | null; site_quality?: SalesReport["site_quality"];
};
type SalesSummary = { items: StoreReport[]; totals: Record<Metric, Total>; reporting_timezone: string; notes: string[] };
type StockSummary = {
  items: { warehouse_id: string; warehouse_name: string; owner_id: string | null; owner_name: string | null; state: string; cutoff_on: string | null; on_hand_units: string | null; store_ids: string[] }[];
  observed_on_hand_units: string | null; is_partial: boolean; queried_at: string;
};
const reasons: Record<string, string> = {
  store_reports_uninitialized: "尚未接入日报来源",
  analytics_catalog_required: "商品目录尚未批准",
  analytics_return_snapshot_required: "退货去重快照尚未初始化",
};
const quantity = (value: number | string | null | undefined) => value == null ? "未知" : `${value} 件`;

function SummaryContent({ today, choices }: { today: string; choices: StoreChoice[] }) {
  const [params, setParams] = useSearchParams();
  const { generation } = useAuthzGeneration();
  const selected = params.getAll("summary_store_id");
  const currentStore = params.get("store_id");
  const ids = selected.length ? selected : currentStore ? [currentStore] : [];
  const idsKey = ids.join(",");
  const from = params.get("summary_from") ?? `${today.slice(0, 7)}-01`;
  const to = params.get("summary_to") ?? today;
  const [retry, setRetry] = useState(0);
  const [selectionError, setSelectionError] = useState("");
  const key = `${generation}:${ids.join(",")}:${from}:${to}:${retry}`;
  const [sales, setSales] = useState<{ key: string; value?: SalesSummary; error?: string }>();
  const [stock, setStock] = useState<{ key: string; value?: StockSummary; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    const selectedIds = new URLSearchParams();
    for (const id of idsKey.split(",").filter(Boolean)) selectedIds.append("store_ids", id);
    const salesQuery = new URLSearchParams(selectedIds);
    salesQuery.set("from_date", from); salesQuery.set("to_date", to);
    void requestApi<SalesSummary>(`/api/dashboard/store-sales-summary?${salesQuery}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setSales({ key, value }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setSales({ key, error: error instanceof Error ? error.message : "经营汇总读取失败" }); });
    void requestApi<StockSummary>(`/api/dashboard/store-inventory-summary?${selectedIds}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setStock({ key, value }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setStock({ key, error: error instanceof Error ? error.message : "共同仓读取失败" }); });
    return () => controller.abort();
  }, [key, idsKey, from, to]);
  const result = sales?.key === key ? sales : undefined;
  const inventory = stock?.key === key ? stock : undefined;
  return <>
    <p className={css.muted}>仅汇总你明确选择且当前有权的店铺。经营数据按各店来源分别读取；共同仓是当前实物余额，独立于经营查询期间。</p>
    <form key={`${generation}:${ids.join(",")}:${from}:${to}`} className={css.card} onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const chosen = form.getAll("stores").filter((id): id is string => typeof id === "string");
      if (!chosen.length) { setSelectionError("请至少选择一家店铺。"); return; }
      setSelectionError("");
      const next = new URLSearchParams(params);
      next.delete("summary_store_id");
      for (const id of chosen) next.append("summary_store_id", id);
      next.set("summary_from", form.get("from") as string); next.set("summary_to", form.get("to") as string);
      setParams(next); setRetry(value => value + 1);
    }}>
      <fieldset className={css.summaryStores}><legend>汇总店铺</legend><div className={css.row}>{choices.map(store => <Checkbox key={store.store_id} name="stores" value={String(store.store_id)} defaultChecked={ids.includes(String(store.store_id))} label={store.display_name} />)}</div></fieldset>
      <div className={css.row}>
        <FormField label="开始日期"><Input type="date" name="from" defaultValue={from} required max={today} /></FormField>
        <FormField label="结束日期"><Input type="date" name="to" defaultValue={to} required max={today} /></FormField>
        <Button type="submit">查询汇总</Button>
        <Button type="button" variant="secondary" onClick={() => setRetry(value => value + 1)}>重新读取</Button>
      </div>
    </form>
    {selectionError && <StatusMessage kind="warning" title="汇总选择未完成">{selectionError}</StatusMessage>}
    <section className={css.card} aria-label="跨店经营汇总">
      <h2>已归属商品的已观察合计 · {from} 至 {to}</h2>
      {!result && <p role="status">正在读取各店经营数据…</p>}
      {result?.error && <StatusMessage kind="danger" title="经营汇总读取失败">{result.error}。请核对权限或来源后重新读取。</StatusMessage>}
      {result?.value && <>
        <div className={css.row}>{(["units", "returns"] as const).map(metric => {
          const total = result.value!.totals[metric];
          return <p key={metric}><strong>{metric === "units" ? "销量" : "退货"} {quantity(total.observed_value)}</strong> · {total.stores_with_value}/{total.selected_stores} 店有可观察数量 · {total.is_partial ? "部分结果，不能视为完整总量" : "所选已归属商品范围完整"} · 来源完整性：{total.source_completeness}</p>;
        })}</div>
        <p className={css.muted}>时区 {result.value.reporting_timezone}；退货按事件日期。各店分别取快照，未匹配／排除数量不猜归商品。</p>
        <div className={css.scroll}><Table aria-label="各店经营与质量"><thead><tr><th>店铺／来源</th><th>销量</th><th>退货</th><th>发布覆盖与质量</th><th>来源与截止</th></tr></thead><tbody>{result.value.items.map(item => <tr key={item.store_id}>
          <th>{item.store_name}<br />来源 {item.report_source_scope_id ?? "未接入"}</th>
          <td>{quantity(item.period?.facts.values.units)}</td><td>{quantity(item.period?.facts.values.returns)}</td>
          <td>{item.period ? <>{(["units", "returns"] as const).map(metric => <p key={metric}>{metric === "units" ? "销量" : "退货"}：{item.period!.facts.quality[metric].is_partial ? "部分" : "当前范围"}／{item.period!.facts.quality[metric].source_completeness}；发布 {item.period!.coverage[metric === "units" ? "business_report" : "return_report"]!.published_days}/{item.period!.coverage[metric === "units" ? "business_report" : "return_report"]!.expected_days} 天</p>)}</> : reasons[item.reason ?? ""] ?? "未初始化，不补零"}</td>
          <td>{item.provenance ? <details><summary>查看版本与限制</summary><p>读取截止 {item.provenance.consistent_as_of}</p><p>最新销售／退货日报 {item.provenance.latest_business_report_date ?? "无"}／{item.provenance.latest_return_report_date ?? "无"}</p><p>目录 v{item.provenance.catalog_version} · 退货快照 {item.provenance.return_dedup_snapshot_id}</p><p>快照 {item.snapshot}</p><p>来源引用 {item.source_reference}</p><p>未匹配销售／退货行 {item.site_quality?.unmatched_business_rows ?? "未知"}／{item.site_quality?.unmatched_return_rows ?? "未知"}；排除销售／退货行 {item.site_quality?.excluded_business_rows ?? "未知"}／{item.site_quality?.excluded_return_rows ?? "未知"}；退货待核行 {item.site_quality?.unresolved_return_rows ?? "未知"}</p></details> : "尚无数量快照"}</td>
        </tr>)}</tbody></Table></div>
        {result.value.notes.map(note => <p key={note} className={css.muted}>{note}</p>)}
      </>}
    </section>
    <section className={css.card} aria-label="共同仓库存汇总">
      <h2>共同仓当前实际在库 · 每仓每货主只计一次</h2>
      <p className={css.muted}>所选店铺可用国内仓的并集；不包含各店独立FBA。实际在库含合格、待检、次品及质量未核，不等于当前可发量，不按店铺拆分货权。</p>
      {!inventory && <p role="status">正在读取共同仓…</p>}
      {inventory?.error && <StatusMessage kind="danger" title="共同仓读取失败">{inventory.error}</StatusMessage>}
      {inventory?.value && <>
        <p>已知实际在库 <strong>{quantity(inventory.value.observed_on_hand_units)}</strong> · {inventory.value.is_partial ? "部分仓未建账或尚无可读仓库" : "已列仓库范围"} · 读取于 {inventory.value.queried_at}</p>
        <div className={css.scroll}><Table aria-label="共同仓唯一余额"><thead><tr><th>仓库</th><th>货主</th><th>实际在库</th><th>可用店铺</th><th>建账截止</th></tr></thead><tbody>{inventory.value.items.map(item => <tr key={`${item.warehouse_id}:${item.owner_id ?? "unknown"}`}><th>{item.warehouse_name}</th><td>{item.owner_name ?? "尚未建账"}</td><td>{quantity(item.on_hand_units)}</td><td>{item.store_ids.map(id => choices.find(store => String(store.store_id) === id)?.display_name ?? id).join("、")}</td><td>{item.cutoff_on ?? "未初始化"}</td></tr>)}</tbody></Table></div>
      </>}
    </section>
  </>;
}

export function StoreSummaryPage({ today }: { today: string }) {
  const { generation } = useAuthzGeneration();
  const [stores, setStores] = useState<{ generation: number; items: StoreChoice[]; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    void requestApi<{ items: StoreChoice[] }>("/api/stores", { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setStores({ generation, items: value.items }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setStores({ generation, items: [], error: error instanceof Error ? error.message : "店铺读取失败" }); });
    return () => controller.abort();
  }, [generation]);
  const current = stores?.generation === generation ? stores : undefined;
  return <main id="main-content" className={css.page}><SalesCenterHeader title="多店经营与共同仓" />
    {!current && <p role="status">正在核对店铺权限…</p>}
    {current?.error ? <StatusMessage kind="danger" title="店铺读取失败">{current.error}</StatusMessage> : current && (current.items.length ? <SummaryContent today={today} choices={current.items} /> : <StatusMessage kind="warning" title="暂无已授权店铺">请由管理员完成店铺授权后使用汇总。</StatusMessage>)}
  </main>;
}
