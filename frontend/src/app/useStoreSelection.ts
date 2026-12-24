import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { requestApi } from "../api/client";
import { setBusinessStore } from "../api/businessStore";
import { abortAllRequestGates } from "../api/requestGate";

export type StoreChoice = { store_id: number; display_name: string; report_source_scope_id: number | null };
type Store = StoreChoice & { authorization_stamp: string };
type Selection = { key: string; identity: string; choices: StoreChoice[]; store?: Store; error?: string; configured: boolean };

export function useStoreSelection(principalId?: number, siteId?: number) {
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<Selection>();
  const [retry, setRetry] = useState(0);
  const sequence = useRef(0);
  const acceptedKey = useRef<string | undefined>(undefined);
  const remembered = useRef<{ identity: string; store?: number }>({ identity: "" });
  const identity = principalId && siteId ? `${principalId}:${siteId}` : "";
  const supplied = new URLSearchParams(location.search).get("store_id");
  const desired = supplied ?? (remembered.current.identity === identity ? remembered.current.store?.toString() : undefined);
  const key = `${identity}:${desired ?? "default"}:${retry}`;

  useEffect(() => {
    if (!identity) { acceptedKey.current = undefined; remembered.current = { identity: "" }; setBusinessStore(undefined); setState(undefined); return; }
    if (acceptedKey.current === key) return;
    acceptedKey.current = undefined;
    const current = ++sequence.current;
    setBusinessStore(undefined);
    abortAllRequestGates();
    const controller = new AbortController();
    void (async () => {
      let choices: StoreChoice[] = [];
      let configured = true;
      try {
        const available = await requestApi<{ items: StoreChoice[]; configured: boolean }>("/api/stores", { signal: controller.signal });
        if (typeof available.configured !== "boolean" || !Array.isArray(available.items)) throw new Error("店铺列表响应不完整，请重新核对。");
        choices = available.items; configured = available.configured;
        if (desired !== undefined && (!/^[1-9][0-9]*$/.test(desired) || !Number.isSafeInteger(Number(desired)))) throw new Error("网址中的店铺选择无效。");
        let store: Store | undefined;
        if (configured) {
          store = await requestApi<Store>("/api/stores/current", { signal: controller.signal, headers: desired ? { "X-Store-Id": desired } : undefined });
          if (!choices.some(choice => choice.store_id === store?.store_id) || !store.authorization_stamp || (desired && String(store.store_id) !== desired)) throw new Error("店铺选择已变化，请重新核对。");
        } else if (desired) {
          throw new Error("该站点尚未配置所选店铺。");
        }
        if (controller.signal.aborted || current !== sequence.current) return;
        remembered.current = { identity, store: store?.store_id };
        setBusinessStore(store?.store_id);
        const resolvedKey = `${identity}:${store?.store_id ?? "default"}:${retry}`;
        acceptedKey.current = resolvedKey;
        setState({ key: resolvedKey, identity, choices, store, configured });
      } catch (error) {
        if (controller.signal.aborted || current !== sequence.current) return;
        setState({ key, identity, choices, configured, error: error instanceof Error ? error.message : "无法核对店铺权限。" });
      }
    })();
    return () => controller.abort();
  }, [identity, desired, key, retry]);

  // Normal links may carry their own filters. Retain the validated selection
  // when they omit store_id, so refresh/back use the same explicit context.
  useEffect(() => {
    if (state?.key !== key || !state.store || supplied !== null) return;
    const search = new URLSearchParams(location.search);
    search.set("store_id", String(state.store.store_id));
    void navigate({ pathname: location.pathname, search: search.toString(), hash: location.hash }, { replace: true, state: location.state as unknown });
  }, [key, location, navigate, state, supplied]);

  const choose = (store: string) => {
    if (!state?.choices.some(item => String(item.store_id) === store)) return;
    const search = new URLSearchParams(location.search);
    search.set("store_id", store);
    for (const name of ["batch_id", "version_id", "dataset_id", "scope_token", "cursor", "fba_scope_id", "scope_id", "read_budget_reference", "return_to"]) search.delete(name);
    let pathname = location.pathname;
    if (pathname === "/catalog" || pathname.startsWith("/catalog/")) {
      search.delete("scope"); search.delete("change_draft");
    }
    if (pathname === "/products" || pathname.startsWith("/products/")) {
      for (const name of ["style_id", "style_ids", "sku_id", "sku_ids", "catalog_version", "group_key", "color_key", "series", "scope", "page", "expected_snapshot", "snapshot", "source_reference", "expected_source", "parent_source_reference"]) search.delete(name);
      if (search.has("fact_basis")) search.set("fact_basis", "current");
      if (/^\/products\/[1-9][0-9]*(?:\/|$)/.test(pathname)) pathname = "/products";
    }
    if (pathname.startsWith("/production/")) {
      for (const name of ["target_id", "wizard_draft", "receipt_draft", "receipt_edit", "receipt_orders", "orders", "order_id", "shipment", "line", "loan_id", "plan_id", "trace_id", "trace_kind", "trace_stage", "trace_summary", "focus_order", "branch_order", "branch_page", "batch_page", "expand_chain", "source", "saved", "operation", "edit"]) search.delete(name);
      if (pathname === "/production/inventory") search.delete("review");
      if (pathname.startsWith("/production/source-drafts/")) search.delete("sample");
      if (pathname.startsWith("/production/stock/")) { search.delete("action"); search.delete("intent"); }
    }
    if (/^\/production\/(orders|shipments|warehouses)\/\d+/.test(pathname)) pathname = pathname.split("/").slice(0, 3).join("/");
    if (/^\/production\/(orders|shipments|stock)\/materials\/[^/]+/.test(pathname)) pathname = pathname.split("/").slice(0, 4).join("/");
    if (/^\/production\/manual-tables\/[^/]+/.test(pathname)) pathname = "/production/manual-tables";
    if (/^\/production\/stock\/movements\/\d+/.test(pathname)) pathname = "/production/stock/movements";
    if (/^\/catalog\/(imports|styles)\/\d+/.test(pathname)) pathname = "/catalog";
    if (/^\/review\/batch\/\d+/.test(pathname)) pathname = "/";
    // The router's existing unsaved/busy/unknown-result blockers decide when
    // navigation may commit. No request context changes before that decision.
    void navigate({ pathname, search: search.toString(), hash: location.hash }, { state: null });
  };
  return { ...state, loading: !!identity && state?.key !== key, choose, reload: () => setRetry(value => value + 1) };
}
