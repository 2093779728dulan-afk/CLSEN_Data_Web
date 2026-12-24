import { afterEach, describe, expect, it, vi } from "vitest";
import { requestApi } from "./client";
import { businessStoreHeaders, businessStoreUrl, setBusinessStore, workspaceStoreSearch, workspaceStoreUrl } from "./businessStore";

afterEach(() => { setBusinessStore(undefined); vi.unstubAllGlobals(); });

describe("store request boundary", () => {
  it("retains store selection in headers and native download/navigation URLs", () => {
    setBusinessStore(12);
    expect(businessStoreHeaders().get("X-Store-Id")).toBe("12");
    expect(businessStoreUrl("/api/production/files/orders/export?from=2026-09-01")).toBe("/api/production/files/orders/export?from=2026-09-01&store_id=12");
    expect(workspaceStoreUrl("/review/2026-09-01?report_type=business_report#main")).toBe("/review/2026-09-01?report_type=business_report&store_id=12#main");
    expect(() => workspaceStoreUrl("https://example.com/private")).toThrow();
  });
  it("keeps validated store context while preserving business filters without mutating the input", () => {
    setBusinessStore(12);
    const original = new URLSearchParams("store_id=11&sku_id=901&from=2026-09-01");
    expect(workspaceStoreSearch(original).toString()).toBe("store_id=12&sku_id=901&from=2026-09-01");
    expect(original.get("store_id")).toBe("11");
  });
  it("rejects a late response after switching stores, even without a request gate", async () => {
    let resolve!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(done => { resolve = done; })));
    setBusinessStore(11);
    const result = requestApi("/api/data-calendar");
    setBusinessStore(12);
    resolve(new Response(JSON.stringify([{ dataset_id: 1 }]), { headers: { "Content-Type": "application/json" } }));
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  });
});
