import { requestApi } from "../../api/client";
import type {
  StyleCardQuery,
  StyleCardResponse,
  StyleLedgerQuery,
  StyleLedgerResponse,
} from "./productAnalyticsTypes";

type QueryValue = string | number | null | undefined;

export type StyleChoices = { catalog_version_id: string | null; rows: { style_id: string; style_code: string; standard_name: string; status: string }[]; page: number; page_size: number; total_rows: number };
export type SkuChoices = { catalog_version_id: string; style: { style_id: string; style_code: string; standard_name: string }; variants: { sku_id: string; standard_color: string; standard_size: string; status: string }[] };
type PickerRead<T> = { promise: Promise<T>; controller: AbortController };
export type PickerCache = { scope: string; styles: Map<string, PickerRead<StyleChoices>>; skus: Map<string, PickerRead<SkuChoices>> };

export function readPickerChoice<T>(cache: Map<string, PickerRead<T>>, key: string, load: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const existing = cache.get(key);
  if (existing) return existing.promise;
  if (cache.size >= 8) {
    const oldest = cache.keys().next().value!;
    cache.get(oldest)!.controller.abort(); cache.delete(oldest);
  }
  const controller = new AbortController();
  const promise = load(controller.signal);
  const entry = { promise, controller };
  cache.set(key, entry);
  void promise.catch(() => { if (cache.get(key) === entry) cache.delete(key); });
  return promise;
}

export function loadStyleChoices(scopeId: string, page: number, search: string, signal: AbortSignal) {
  const parameters = new URLSearchParams({ picker: "true", contract_version: "2", report_source_scope_id: scopeId, page: String(page), page_size: "50", search });
  return requestApi<StyleChoices>(`/api/catalog/styles?${parameters}`, { signal });
}
export function loadSkuChoices(styleId: string, scopeId: string, signal: AbortSignal) {
  const parameters = new URLSearchParams({ picker: "true", contract_version: "2", report_source_scope_id: scopeId });
  return requestApi<SkuChoices>(`/api/catalog/styles/${encodeURIComponent(styleId)}?${parameters}`, { signal });
}

function append(
  parameters: URLSearchParams,
  name: string,
  value: QueryValue,
): void {
  if (value !== null && value !== undefined) parameters.set(name, String(value));
}

function ledgerParameters(query: StyleLedgerQuery): URLSearchParams {
  const parameters = new URLSearchParams();
  append(parameters, "from", query.from);
  append(parameters, "to", query.to);
  append(parameters, "search", query.search);
  for (const id of query.style_ids ?? []) parameters.append("style_ids", id);
  for (const id of query.sku_ids ?? []) parameters.append("sku_ids", id);
  append(parameters, "category_id", query.category_id);
  append(parameters, "sort", query.sort);
  append(parameters, "direction", query.direction);
  append(parameters, "page", query.page);
  append(parameters, "page_size", query.page_size);
  append(parameters, "catalog_version", query.catalog_version);
  append(parameters, "fact_basis", query.fact_basis);
  append(parameters, "return_basis", query.return_basis);
  return parameters;
}

function cardParameters(query: StyleCardQuery): URLSearchParams {
  const parameters = new URLSearchParams();
  parameters.set("contract_version", "2");
  append(parameters, "from", query.from);
  append(parameters, "to", query.to);
  append(parameters, "metric", query.metric);
  append(parameters, "dimension", query.dimension);
  append(parameters, "color_key", query.color_key);
  append(parameters, "series", query.series && query.series.length > 0 ? query.series.join(",") : undefined);
  append(parameters, "catalog_version", query.catalog_version);
  append(parameters, "fact_basis", query.fact_basis);
  append(parameters, "return_basis", query.return_basis);
  return parameters;
}

function withQuery(path: string, parameters: URLSearchParams): string {
  const query = parameters.toString();
  return query ? `${path}?${query}` : path;
}

export function loadStyleLedger(
  query: StyleLedgerQuery,
  signal?: AbortSignal,
): Promise<StyleLedgerResponse> {
  return requestApi<StyleLedgerResponse>(
    withQuery("/api/dashboard/style-ledger", ledgerParameters(query)),
    { signal },
  );
}

export function loadStyleCard(
  styleId: string,
  query: StyleCardQuery,
  signal?: AbortSignal,
): Promise<StyleCardResponse> {
  return requestApi<StyleCardResponse>(
    withQuery(
      `/api/dashboard/styles/${encodeURIComponent(styleId)}/card`,
      cardParameters(query),
    ),
    { signal },
  );
}
