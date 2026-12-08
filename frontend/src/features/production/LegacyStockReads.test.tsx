import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { ProductionWorkspace } from "./ProductionWorkspace";
import { ReceiptPanel, ShipmentPanel } from "./WorkbenchOperations";
import type { Document } from "./types";
import type { WorkbenchStock } from "./WorkbenchFields";

const read = vi.hoisted(() => vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>());
vi.mock("../../api/client", async original => ({ ...await original<typeof import("../../api/client")>(), requestApi: read }));
const stock: WorkbenchStock = { writes_enabled: true, scopes: [{ warehouse_id: "2", owner_id: "3", warehouse_name: "虚构仓", owner_name: "虚构货权", warehouse_type: "OWN", warehouse_status: "ACTIVE" }], items: [] };
const order: Document = { id: "10", system_number: "PO-SIM-10", business_number: "SIM-10", status: "CONFIRMED", revision: "1", business_date: "2026-12-08", notes: "", receipt_warehouse_id: "2", receipt_owner_id: "3", expected_units: "20", actual_units: "0", lines: [
  { id: "501", sku_id: "1001", sku_label: "SIM Blue M", expected_units: "10", actual_units: "0", difference_units: "10", received_units: "0" },
  { id: "502", sku_id: "1002", sku_label: "SIM Blue L", expected_units: "10", actual_units: "0", difference_units: "10", received_units: "0" },
] };
const draft: Document = { ...order, id: "88", system_number: "SH-SIM-88", status: "DRAFT", warehouse_id: "2", owner_id: "3", sources: [
  { sku_id: "1001", actual_units: "1", fulfillment_mode: "WAREHOUSE_STOCK", allocations: [{ order_line_id: "501", units: "1" }] },
  { sku_id: "1001", actual_units: "2", fulfillment_mode: "WAREHOUSE_STOCK", allocations: [{ order_line_id: "503", units: "2" }] },
  { sku_id: "1002", actual_units: "3", fulfillment_mode: "WAREHOUSE_STOCK", allocations: [] },
  { sku_id: "1003", actual_units: "4", fulfillment_mode: "PRODUCTION_DIRECT", allocations: [] },
] };
function response(init?: RequestInit) {
  const body = JSON.parse(init!.body as string) as { warehouse_id: string; owner_id: string; items: { sku_id: string; order_line_ids: string[] }[] };
  return { items: body.items.map(item => ({ ...item, warehouse_id: body.warehouse_id, owner_id: body.owner_id, state: "ready", on_hand_units: "20", free_available_units: "8", own_reserved_units: item.order_line_ids.length ? "3" : "0", dispatch_allowed_units: item.order_line_ids.length ? "11" : "8", held_units: "1", qualified_units: "20", pending_units: "0", defective_units: "0", unassessed_units: "0" })) };
}
function mount(element: React.ReactNode, entry = "/production/orders/10") {
  const router = createMemoryRouter([{ path: "/production/*", element: <AuthzGenerationProvider boundary={{ principalId: 1, roles: ["admin"], siteId: 1, siteConfigVersionId: 1 }} onRevoked={() => undefined}>{element}</AuthzGenerationProvider> }], { initialEntries: [entry] });
  render(<RouterProvider router={router} />);
}
const batches = () => read.mock.calls.filter(([path]) => path.endsWith("/availability-batch"));
beforeEach(() => {
  read.mockReset();
  const NativeRequest = globalThis.Request;
  vi.stubGlobal("Request", class extends NativeRequest { constructor(input: RequestInfo | URL, init?: RequestInit) { const { signal, ...options } = init ?? {}; super(input, options); if (signal) Object.defineProperty(this, "signal", { value: signal }); } });
  read.mockImplementation(async (path, init) => {
    await Promise.resolve();
    if (path.endsWith("/availability-batch")) return response(init);
    if (path.includes("/availability?")) return stock; // Any legacy per-SKU call must be detected below.
    if (path.includes("/skus?")) return { items: ["1001", "1002", "1003"].map(sku_id => ({ sku_id, label: `SIM ${sku_id}`, status: "active", code: `SIM-${sku_id}` })) };
    if (path === "/api/production/shipments/88") return draft;
    if (path === "/api/production/orders/10") return order;
    return { items: [], page: 1, page_size: 20, total: 0 };
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("batches mixed legacy sources once, merges reservation references and excludes direct production", async () => {
  mount(<ProductionWorkspace canWrite />, "/production/shipments/88/edit");
  await waitFor(() => expect(batches()).toHaveLength(1));
  expect(JSON.parse(batches()[0]![1]!.body as string)).toEqual({ warehouse_id: "2", owner_id: "3", items: [{ sku_id: "1001", order_line_ids: ["501", "503"] }, { sku_id: "1002", order_line_ids: [] }] });
  expect(read.mock.calls.some(([path]) => path.includes("sku_id="))).toBe(false);
  await screen.findAllByText("本次当前允许 11 件");
  await userEvent.clear(screen.getByLabelText(/本次实际数量 1/));
  await userEvent.type(screen.getByLabelText(/本次实际数量 1/), "7");
  expect(batches()).toHaveLength(1);
  await userEvent.click(screen.getAllByRole("button", { name: "刷新当前可发量" })[0]!);
  await waitFor(() => expect(batches()).toHaveLength(2));
  expect(screen.getByLabelText(/本次实际数量 1/)).toHaveValue("7");
});

it("shares one batch across the legacy one-order shipment and retains input on failure and reread", async () => {
  let fail = false;
  const original = read.getMockImplementation()!;
  read.mockImplementation((path, init) => path.endsWith("/availability-batch") && fail ? Promise.reject(new Error("SIM batch interrupted")) : original(path, init));
  mount(<ShipmentPanel order={order} stock={stock} canWrite saved={() => undefined} />);
  await waitFor(() => expect(batches()).toHaveLength(1));
  const table = await screen.findByRole("table", { name: "本次出货产品" });
  const input = within(table).getByRole("textbox", { name: "SIM Blue M本次出货" });
  await userEvent.type(input, "7");
  expect(batches()).toHaveLength(1);
  fail = true;
  await userEvent.click(within(table).getAllByRole("button", { name: "刷新" })[0]!);
  await screen.findAllByText("SIM batch interrupted");
  expect(input).toHaveValue("7");
  fail = false;
  await userEvent.click(within(table).getAllByRole("button", { name: "刷新" })[0]!);
  await waitFor(() => expect(batches()).toHaveLength(3));
  await waitFor(() => expect(screen.queryByText("SIM batch interrupted")).not.toBeInTheDocument());
  expect(input).toHaveValue("7");
  expect(read.mock.calls.some(([path]) => path.includes("sku_id="))).toBe(false);
});

it("loads receipt inventory reference on demand in one batch without claiming reservation allowance", async () => {
  mount(<ReceiptPanel order={order} stock={stock} canWrite saved={() => undefined} />);
  expect(batches()).toHaveLength(0);
  await userEvent.click(screen.getByText("库存参照", { exact: true }));
  await waitFor(() => expect(batches()).toHaveLength(1));
  expect((JSON.parse(batches()[0]![1]!.body as string) as { items: unknown[] }).items).toEqual([{ sku_id: "1001", order_line_ids: [] }, { sku_id: "1002", order_line_ids: [] }]);
  const table = await screen.findByRole("table", { name: "本仓当前库存" });
  await waitFor(() => expect(within(table).getAllByText("20")).toHaveLength(2));
  await act(async () => { await Promise.resolve(); });
  expect(read.mock.calls.some(([path]) => path.includes("sku_id="))).toBe(false);
});
