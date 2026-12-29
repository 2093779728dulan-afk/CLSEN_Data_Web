import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { DirectoryRecord } from "./directoryTypes";
import { FbaOpening } from "./FbaOpening";

const api = vi.hoisted(() => ({ ready: true, submit: vi.fn<(path: string, payload: Record<string, unknown>) => void>() }));
vi.mock("./FbaFileUpload", () => ({ FbaFileUpload: () => null }));
vi.mock("./useProductionApi", () => ({
  useCommand: () => ({ busy: false, unknown: false, submit: api.submit }),
  useLoad: (path: string) => ({ current: true, loading: false, value: path.includes("opening-context")
    ? { state: api.ready ? "ready" : "not_configured" }
    : { store: "SIM store", catalog_version: "1:1", issues: [], identities: [{ sku_id: "1", seller_sku: "SIM-S", asin: "SIM-ASIN", fnsku: "SIM-FNSKU" }] } }),
}));
beforeEach(() => { api.ready = true; api.submit.mockReset(); });
function mount() {
  render(<MemoryRouter><FbaOpening record={{ id: "7", seller_account: "scope:1", marketplace: "amazon_us" } as DirectoryRecord} catalog={[]} sourceId={1} sourceName="SIM store" saved={() => undefined} /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText(/期初截止日期/), { target: { value: "2026-12-21" } });
  fireEvent.change(screen.getByLabelText(/期初依据/), { target: { value: "Synthetic zero opening" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /确认截止日期各商品库存为0/ }));
}
it("opens FBA without owner inputs and delegates the inventory binding to the server", () => {
  mount();
  expect(screen.queryByLabelText(/货主/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /启用/ }));
  expect(api.submit).toHaveBeenCalledTimes(1);
  const payload = api.submit.mock.calls[0]![1];
  expect(payload).toMatchObject({ warehouse_id: "7", report_source_scope_id: "1", cutoff_on: "2026-12-21" });
  expect(payload).not.toHaveProperty("owner_id");
});
it("does not submit when automatic initialization configuration is missing", () => {
  api.ready = false; mount();
  fireEvent.click(screen.getByRole("button", { name: /启用/ }));
  expect(api.submit).not.toHaveBeenCalled();
  expect(screen.getByText(/库存初始化范围尚未配置/)).toBeVisible();
});
