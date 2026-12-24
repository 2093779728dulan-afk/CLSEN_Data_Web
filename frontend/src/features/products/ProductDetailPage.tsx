import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { workspaceStoreSearch } from "../../api/businessStore";
import { analyticsError, type AnalyticsFailure } from "./analyticsError";
import { ProductDetailAnalysisView } from "./ProductDetailAnalysisView";
import { parseProductDetailSearch } from "./productDetailState";
import { loadSalesAnalysis, type AnalysisQuery, type SalesAnalysis } from "./salesAnalysisApi";

type DetailLocationState = { focusId?: string; ledgerUrl?: string; reportUrl?: string; groupReturnUrl?: string };
export function ProductDetailPage({ today }: { today: string }) {
  const { style_id: styleId = "" } = useParams();
  const location = useLocation();
  const state = (location.state ?? {}) as DetailLocationState;
  const { generation } = useAuthzGeneration();
  const [parameters, setParameters] = useSearchParams();
  const raw = parameters.toString();
  const query = useMemo<AnalysisQuery>(() => {
    const params = new URLSearchParams(raw);
    const view = parseProductDetailSearch(params, today);
    const grain = params.get("grain");
    const dimension = params.get("dimension");
    const sku = params.get("sku_id");
    return { from: view.from, to: view.to, fact_basis: view.fact_basis,
      catalog_version: view.catalog_version ?? undefined, return_basis: view.return_basis,
      grain: grain === "day" || grain === "month" || grain === "quarter" || grain === "year" ? grain : "week",
      dimension: dimension === "color" || dimension === "size" || dimension === "sku" ? dimension : "total",
      sku_id: sku && /^[1-9][0-9]*$/.test(sku) ? sku : undefined };
  }, [raw, today]);
  const groupKey = query.dimension !== "total" ? parameters.get("group_key") ?? undefined : undefined;
  const canonicalParams = workspaceStoreSearch(new URLSearchParams(Object.entries(query ?? {}).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)])));
  if (groupKey !== undefined) canonicalParams.set("group_key", groupKey);
  const canonical = canonicalParams.toString();
  useEffect(() => { if (raw !== canonical) setParameters(new URLSearchParams(canonical), { replace: true, state: location.state as DetailLocationState | null }); }, [raw, canonical, location.state, setParameters]);
  const key = JSON.stringify([styleId, generation, query]);
  const [loaded, setLoaded] = useState<{ key: string; styleId: string; generation: typeof generation; value: SalesAnalysis; options: SalesAnalysis["variants"] }>();
  const [failure, setFailure] = useState<{ key: string; value: AnalyticsFailure }>();
  const [loadingKey, setLoadingKey] = useState<string>();
  const [reload, setReload] = useState(0);
  const sequence = useRef(0);
  const pendingUpdate = useRef<{ locationKey: string; query: AnalysisQuery } | undefined>(undefined);
  useLayoutEffect(() => { pendingUpdate.current = undefined; }, [location.key]);
  useEffect(() => {
    const current = ++sequence.current;
    const controller = new AbortController();
    setLoadingKey(key); setFailure(undefined);
    const [, , selection] = JSON.parse(key) as [string, unknown, AnalysisQuery];
    void loadSalesAnalysis(styleId, selection, controller.signal).then(value => {
      if (controller.signal.aborted || current !== sequence.current) return;
      setLoaded(previous => ({ key, styleId, generation, value, options: selection.sku_id && previous?.styleId === styleId && previous.generation === generation && previous.value.provenance.catalog_version_id === value.provenance.catalog_version_id ? previous.options : value.variants })); setLoadingKey(undefined);
    }).catch((error: unknown) => {
      if (controller.signal.aborted || current !== sequence.current) return;
      setFailure({ key, value: analyticsError(error, "经营数据读取失败，请重试。") }); setLoadingKey(undefined);
    });
    return () => controller.abort();
  }, [key, reload, styleId, generation]);
  const response = loaded?.key === key && failure?.key !== key ? loaded.value : undefined;
  const listTarget = state.ledgerUrl?.startsWith("?") ? `/products${state.ledgerUrl}` : state.reportUrl && /^\/products(?:\/reports)?\?/.test(state.reportUrl) ? state.reportUrl : `/products?from=${query?.from}&to=${query?.to}&return_basis=${query?.return_basis}&fact_basis=${query?.fact_basis}${query?.catalog_version ? `&catalog_version=${query.catalog_version}` : ""}`;
  const groupReturn = state.groupReturnUrl?.startsWith(`/products/${styleId}?`) ? state.groupReturnUrl : undefined;
  function update(change: Partial<NonNullable<AnalysisQuery>>, groupReturnUrl?: string) {
    const current = pendingUpdate.current?.locationKey === location.key ? pendingUpdate.current.query : query;
    const next = { ...current, ...change };
    pendingUpdate.current = { locationKey: location.key, query: next };
    setParameters(workspaceStoreSearch(new URLSearchParams(Object.entries(next).filter(([, value]) => value !== undefined).map(([name, value]) => [name, String(value)]))), { state: groupReturnUrl ? { ...state, groupReturnUrl } : location.state as DetailLocationState | null });
  }
  return <ProductDetailAnalysisView styleId={styleId} today={today} listTarget={groupReturn ?? listTarget} focusId={state.focusId} reportUrl={state.reportUrl}
    query={query} skuOptions={loaded?.styleId === styleId && loaded.generation === generation ? loaded.options : []} response={response} failure={failure?.key === key ? failure.value : undefined}
    loading={loadingKey === key} onUpdate={update} onRetry={() => setReload(value => value + 1)} backLabel={groupReturn ? "返回分组分析" : undefined}
    groupKey={groupKey} analysisUrl={`${location.pathname}?${canonical}`} onSelectGroup={selected => { const next = new URLSearchParams(canonical); if (selected === undefined) next.delete("group_key"); else next.set("group_key", selected); setParameters(next, { state: location.state as DetailLocationState | null }); }}
    onSelectSku={id => update({ sku_id: id, dimension: "sku" }, `${location.pathname}?${canonical}`)} />;
}
