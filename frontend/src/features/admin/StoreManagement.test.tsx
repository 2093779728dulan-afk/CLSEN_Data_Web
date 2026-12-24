import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { setBusinessStore } from "../../api/businessStore";
import { StoreManagementPage } from "./StoreManagement";

type WriteOptions = { method?: string; headers?: HeadersInit; body: Record<string, unknown>; operationKey: string };
const api = vi.hoisted(() => ({ read: vi.fn<(path: string, options?: RequestInit) => Promise<unknown>>(), write: vi.fn<(path: string, options: WriteOptions) => Promise<unknown>>() }));
vi.mock("../../api/client", async original => ({ ...await original<typeof import("../../api/client")>(), requestApi: api.read, writeApi: api.write }));
const bindings = [
  { id: "7", name: "广州FBA一仓", status: "ACTIVE", revision: "1", report_source_scope_id: "1", seller_account: "scope:1", scope_count: "1", binding_conflict: false },
  { id: "9", name: "广州FBA二仓", status: "ACTIVE", revision: "1", report_source_scope_id: "1", seller_account: "scope:1", scope_count: "0", binding_conflict: false },
  { id: "8", name: "武汉FBA仓", status: "ACTIVE", revision: "1", report_source_scope_id: "2", seller_account: "scope:2", scope_count: "1", binding_conflict: false },
  { id: "10", name: "广州待绑定仓", status: "ACTIVE", revision: "3", report_source_scope_id: null, seller_account: "scope:1", scope_count: "0", binding_conflict: false },
];
beforeEach(() => {
  setBusinessStore(1); api.read.mockReset(); api.write.mockReset();
  api.read.mockImplementation(async (path: string) => {
    await Promise.resolve();
    if (path === "/api/admin/stores") return { items: [{ id: 1, code: "guangzhou", display_name: "广州店", status: "active", revision: 1, report_source_scope_id: 1, legacy_default: 1 }, { id: 2, code: "wuhan", display_name: "武汉店", status: "active", revision: 1, report_source_scope_id: 2, legacy_default: 0 }] };
    if (path === "/api/admin/users") return [];
    if (path === "/api/admin/store-report-sources") return { items: [{ id: 1, seller_account_display_name: "广州卖家", marketplace_scope_code: "amazon_us", store_id: 1 }, { id: 2, seller_account_display_name: "武汉卖家", marketplace_scope_code: "amazon_us", store_id: 2 }] };
    if (path === "/api/production/fba-warehouse-bindings") return { items: bindings };
    if (path === "/api/production/warehouse-access" || /\/api\/admin\/stores\/\d+\/users/.test(path)) return { items: [] };
    if (path.startsWith("/api/production/commands/")) return { id: "10" };
    throw Error(`Unexpected store test path ${path}`);
  });
  api.write.mockResolvedValue({ id: "10" });
});
afterEach(() => { cleanup(); setBusinessStore(undefined); });
function mount() {
  const router = createMemoryRouter([{ path: "*", element: <AuthzGenerationProvider boundary={{ principalId: 1, roles: ["admin"], siteId: 1, siteConfigVersionId: 1, storeId: 1 }} onRevoked={() => undefined}><StoreManagementPage /></AuthzGenerationProvider> }], { initialEntries: ["/stores"] });
  render(<RouterProvider router={router} />);
  return router;
}
it("shows multiple FBA warehouses for one store and keeps management selection separate from the workspace", async () => {
  mount();
  const table = await screen.findByRole("table", { name: "广州店的FBA绑定列表" });
  expect(within(table).getByText("广州FBA一仓")).toBeVisible();
  expect(within(table).getByText("广州FBA二仓")).toBeVisible();
  expect(within(table).queryByText("武汉FBA仓")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /武汉店 使用中/ }));
  expect(await screen.findByRole("table", { name: "武汉店的FBA绑定列表" })).toHaveTextContent("武汉FBA仓");
  expect(screen.queryByRole("table", { name: "广州店的FBA绑定列表" })).not.toBeInTheDocument();
});
it("creates and binds a warehouse with the managed store's explicit context", async () => {
  mount(); await screen.findByRole("table", { name: "广州店的FBA绑定列表" });
  await userEvent.click(screen.getByRole("button", { name: /武汉店 使用中/ }));
  await userEvent.click(await screen.findByRole("button", { name: "新增并绑定FBA仓" }));
  const dialog = within(screen.getByRole("dialog", { name: "新增并绑定FBA仓" }));
  await userEvent.type(dialog.getByRole("textbox", { name: "FBA仓库名称" }), "武汉FBA二仓");
  await userEvent.click(dialog.getByRole("button", { name: "确认绑定" }));
  await waitFor(() => expect(api.write).toHaveBeenCalled());
  expect(api.write.mock.calls[0]![0]).toBe("/api/production/warehouses");
  expect(api.write.mock.calls[0]![1].headers).toEqual({ "X-Store-Id": "2" });
  expect(api.write.mock.calls[0]![1].body).toMatchObject({ seller_account: "scope:2", name: "武汉FBA二仓", type: "FBA" });
});
it("offers only an unbound warehouse with the same confirmed seller source", async () => {
  mount(); await screen.findByRole("table", { name: "广州店的FBA绑定列表" });
  await userEvent.click(screen.getByRole("button", { name: "绑定已有FBA仓" }));
  const dialog = within(screen.getByRole("dialog", { name: "绑定已有FBA仓" }));
  expect(dialog.queryByRole("option", { name: "武汉FBA仓" })).not.toBeInTheDocument();
  await userEvent.selectOptions(dialog.getByRole("combobox", { name: "选择未绑定的FBA仓" }), "10");
  await userEvent.type(dialog.getByRole("textbox", { name: "绑定原因" }), "核对原来源后补齐绑定");
  await userEvent.click(dialog.getByRole("button", { name: "确认绑定" }));
  await waitFor(() => expect(api.write).toHaveBeenCalled());
  expect(api.write.mock.calls[0]![0]).toBe("/api/production/fba-warehouse-bindings/10");
  expect(api.write.mock.calls[0]![1].headers).toEqual({ "X-Store-Id": "1" });
  expect(api.write.mock.calls[0]![1].body).toMatchObject({ expected_revision: "3" });
});
it("keeps the original store header and operation key when resolving an uncertain binding", async () => {
  api.write.mockRejectedValueOnce(Error("connection interrupted"));
  mount(); await screen.findByRole("table", { name: "广州店的FBA绑定列表" });
  await userEvent.click(screen.getByRole("button", { name: "新增并绑定FBA仓" }));
  const dialog = within(screen.getByRole("dialog", { name: "新增并绑定FBA仓" }));
  await userEvent.type(dialog.getByRole("textbox", { name: "FBA仓库名称" }), "广州FBA三仓");
  await userEvent.click(dialog.getByRole("button", { name: "确认绑定" }));
  await dialog.findByText("保存结果待核实，已锁定当前输入");
  expect(dialog.getByRole("textbox", { name: "FBA仓库名称" })).toBeDisabled();
  await userEvent.click(dialog.getByRole("button", { name: "查询原操作结果" }));
  await waitFor(() => expect(api.read).toHaveBeenCalledWith(`/api/production/commands/${api.write.mock.calls[0]![1].operationKey}`, { headers: { "X-Store-Id": "1" } }));
  expect(api.write).toHaveBeenCalledTimes(1);
});
it("locks an uncertain store creation and resends the same command", async () => {
  api.write.mockRejectedValueOnce(Error("connection interrupted"));
  mount(); await screen.findByRole("table", { name: "广州店的FBA绑定列表" });
  await userEvent.click(screen.getByRole("button", { name: "新增店铺" }));
  const dialog = within(screen.getByRole("dialog", { name: "新增店铺" }));
  await userEvent.type(dialog.getByRole("textbox", { name: "固定编码" }), "synthetic_test");
  await userEvent.type(dialog.getByRole("textbox", { name: "店铺名称" }), "合成测试店");
  await userEvent.click(dialog.getByRole("button", { name: "创建店铺" }));
  await dialog.findByText("保存结果待核实，已锁定当前输入");
  expect(dialog.getByRole("textbox", { name: "固定编码" })).toBeDisabled();
  await userEvent.click(dialog.getByRole("button", { name: "重发原操作" }));
  await waitFor(() => expect(api.write).toHaveBeenCalledTimes(2));
  expect(api.write.mock.calls[1]![1].operationKey).toBe(api.write.mock.calls[0]![1].operationKey);
  expect(api.write.mock.calls[1]![1].body).toEqual(api.write.mock.calls[0]![1].body);
});
it("keeps an edited store name when a user cancels leaving the page", async () => {
  const router = mount(); await screen.findByRole("table", { name: "广州店的FBA绑定列表" });
  const name = screen.getByRole("textbox", { name: "店铺名称" });
  await userEvent.clear(name); await userEvent.type(name, "广州店待保存名称");
  await act(() => router.navigate("/home"));
  const prompt = within(await screen.findByRole("dialog", { name: "还有未保存的内容" }));
  await userEvent.click(prompt.getByRole("button", { name: "继续填写" }));
  expect(router.state.location.pathname).toBe("/stores");
  expect(name).toHaveValue("广州店待保存名称");
  expect(api.write).not.toHaveBeenCalled();
});
