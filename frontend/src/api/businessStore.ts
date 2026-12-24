/** One browser workspace selection; every server request still checks access. */
let selected: number | undefined;
let revision = 0;

export function setBusinessStore(value?: number) {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) throw new Error("店铺选择无效。");
  if (selected !== value) { selected = value; revision++; }
}

export function businessStoreBoundary() { return { storeId: selected, revision }; }

export function businessStoreHeaders(input?: HeadersInit): Headers {
  const headers = new Headers(input);
  if (!headers.has("X-Store-Id") && selected !== undefined) headers.set("X-Store-Id", String(selected));
  return headers;
}

export function workspaceStoreSearch(parameters: URLSearchParams): URLSearchParams {
  const search = new URLSearchParams(parameters);
  if (selected !== undefined) search.set("store_id", String(selected));
  return search;
}

export function businessStoreUrl(path: string): string {
  if (!path.startsWith("/api/")) throw new Error("店铺下载必须使用本站接口。");
  return workspaceStoreUrl(path);
}

export function workspaceStoreUrl(path: string): string {
  if (selected === undefined) return path;
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin) throw new Error("店铺上下文不能传给外站。");
  url.search = workspaceStoreSearch(url.searchParams).toString();
  return `${url.pathname}${url.search}${url.hash}`;
}
