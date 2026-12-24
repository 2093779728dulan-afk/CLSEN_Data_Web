import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Link, RouterProvider, useBlocker } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { businessStoreBoundary, setBusinessStore } from "../api/businessStore";
import { useStoreSelection } from "./useStoreSelection";

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../api/client", () => ({ requestApi: api.request }));

function Editor({ choose }: { choose: () => void }) {
  const [dirty, setDirty] = useState(false);
  const blocker = useBlocker(dirty);
  return <><label><input type="checkbox" checked={dirty} onChange={event => setDirty(event.target.checked)} />未保存</label><button onClick={choose}>切到武汉</button>{blocker.state === "blocked" && <button onClick={() => blocker.proceed()}>确认离开</button>}<Link to="/versions">版本记录</Link></>;
}
function Probe() {
  const stores = useStoreSelection(7, 1);
  if (stores.loading) return <p>核对中</p>;
  return <><p>{stores.store?.display_name ?? "旧站点"}</p>{stores.error && <p>{stores.error}</p>}<Editor choose={() => stores.choose("12")} /></>;
}

beforeEach(() => {
  const NativeRequest = globalThis.Request;
  vi.stubGlobal("Request", class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      const { signal, ...options } = init ?? {};
      super(input, options);
      if (signal) Object.defineProperty(this, "signal", { value: signal });
    }
  });
  setBusinessStore(undefined); api.request.mockReset();
  api.request.mockImplementation((path: string, options?: RequestInit) => {
    if (path === "/api/stores") return Promise.resolve({ configured: true, items: [{ store_id: 11, display_name: "广州" }, { store_id: 12, display_name: "武汉" }] });
    const store = new Headers(options?.headers).get("X-Store-Id") ?? "11";
    if (store === "99") return Promise.reject(new Error("无权使用店铺"));
    return Promise.resolve({ store_id: Number(store), display_name: store === "11" ? "广州" : "武汉", authorization_stamp: `${store}:r1`, report_source_scope_id: Number(store) + 10 });
  });
});
afterEach(() => { setBusinessStore(undefined); vi.unstubAllGlobals(); });

describe("workspace store selection", () => {
  it.each([
    ["/production/inventory?review=old-review", "/production/inventory"],
    ["/production/orders/materials/old-batch", "/production/orders/materials"],
    ["/production/shipments/materials/old-batch", "/production/shipments/materials"],
    ["/production/stock/materials/old-batch", "/production/stock/materials"],
    ["/production/manual-tables/old-batch", "/production/manual-tables"],
    ["/production/stock/movements/8/edit?loan_id=3&plan_id=4", "/production/stock/movements"],
    ["/production/overview?trace_kind=shipment&trace_id=6&focus_order=4&receipt_edit=3&receipt_orders=4&receipt_draft=8&branch_order=4&branch_page=3&batch_page=2", "/production/overview"],
    ["/production/orders/4?operation=guided&shipment=6&line=2&edit=1&return_to=%2Fproduction%2Forders%2F4", "/production/orders"],
    ["/production/orders/receipts/new?orders=4:1&receipt_draft=8", "/production/orders/receipts/new"],
    ["/production/shipments/import?target_id=6", "/production/shipments/import"],
    ["/production/source-drafts?source=old-source&saved=old-source", "/production/source-drafts"],
    ["/production/source-drafts/shipments?sample=old-source", "/production/source-drafts/shipments"],
    ["/production/stock/loans?action=return&intent=repay&loan_id=3", "/production/stock/loans"],
    ["/products/501?sku_id=901&catalog_version=52&group_key=old", "/products"],
    ["/products/reports?style_ids=501&sku_ids=901&snapshot=old&page=4&scope=21", "/products/reports"],
    ["/products/daily?style_id=501&source_reference=old", "/products/daily"],
    ["/products/identities?style_id=501&catalog_version=52", "/products/identities"],
    ["/catalog/styles/8?scope=21&change_draft=4&return_to=%2Fcatalog%2Fimports%2F3", "/catalog"],
  ])("leaves the old store resource behind when switching from %s", async (entry, pathname) => {
    const router = createMemoryRouter([{ path: "*", element: <Probe /> }], { initialEntries: [`${entry}${entry.includes("?") ? "&" : "?"}store_id=11&q=shirt&from=2026-09-01`] });
    render(<RouterProvider router={router} />);
    await screen.findByText("广州");
    fireEvent.click(screen.getByText("切到武汉"));
    await screen.findByText("武汉");
    expect(router.state.location.pathname).toBe(pathname);
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({ store_id: "12", q: "shirt", from: "2026-09-01" });
  });

  it.each(["/catalog", "/catalog/styles/8", "/products"])("clears the old store catalog source when switching from %s", async pathname => {
    const router = createMemoryRouter([{ path: "*", element: <Probe /> }], { initialEntries: [`${pathname}?store_id=11&scope=21&query=shirt`] });
    render(<RouterProvider router={router} />);
    await screen.findByText("广州");
    fireEvent.click(screen.getByText("切到武汉"));
    await screen.findByText("武汉");
    const search = new URLSearchParams(router.state.location.search);
    expect(search.get("store_id")).toBe("12");
    expect(search.get("scope")).toBeNull();
    expect(search.get("query")).toBe("shirt");
    expect(router.state.location.pathname).toBe(pathname.startsWith("/catalog/styles/") ? "/catalog" : pathname);
    expect(businessStoreBoundary().storeId).toBe(12);
  });
  it("waits for the existing leave blocker before changing request context", async () => {
    const router = createMemoryRouter([{ path: "*", element: <Probe /> }], { initialEntries: ["/products?store_id=11"] });
    render(<RouterProvider router={router} />);
    await screen.findByText("广州");
    expect(businessStoreBoundary().storeId).toBe(11);
    fireEvent.click(screen.getByLabelText("未保存"));
    fireEvent.click(screen.getByText("切到武汉"));
    await screen.findByText("确认离开");
    expect(router.state.location.search).toBe("?store_id=11");
    expect(businessStoreBoundary().storeId).toBe(11);
    fireEvent.click(screen.getByText("确认离开"));
    await screen.findByText("武汉");
    expect(businessStoreBoundary().storeId).toBe(12);
    fireEvent.click(screen.getByText("版本记录"));
    await waitFor(() => expect(router.state.location.search).toBe("?store_id=12"));
    expect(screen.getByText("武汉")).toBeVisible();
    expect(api.request.mock.calls.filter(([path]) => path === "/api/stores/current")).toHaveLength(2);
  });
  it("allows choosing an authorized store after an invalid bookmarked store", async () => {
    const router = createMemoryRouter([{ path: "*", element: <Probe /> }], { initialEntries: ["/products?store_id=99"] });
    render(<RouterProvider router={router} />);
    await screen.findByText("无权使用店铺");
    expect(businessStoreBoundary().storeId).toBeUndefined();
    fireEvent.click(screen.getByText("切到武汉"));
    await screen.findByText("武汉");
    expect(businessStoreBoundary().storeId).toBe(12);
  });
});


it("keeps a malformed store response blocked instead of entering legacy mode", async () => {
  api.request.mockResolvedValue({});
  const router = createMemoryRouter([{ path: "*", element: <Probe /> }], { initialEntries: ["/products"] });
  render(<RouterProvider router={router} />);
  expect(await screen.findByText("店铺列表响应不完整，请重新核对。")).toBeVisible();
  expect(businessStoreBoundary().storeId).toBeUndefined();
  expect(api.request).toHaveBeenCalledTimes(1);
});
