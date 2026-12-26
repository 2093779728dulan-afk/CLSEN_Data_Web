import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { StoreSetupPanel } from "./StoreSetupPanel";

const api = vi.hoisted(() => ({ write: vi.fn<(path: string, options: { body: Record<string, unknown>; operationKey?: string; idempotent?: boolean }) => Promise<unknown>>() }));
vi.mock("../../api/client", async original => ({ ...await original<typeof import("../../api/client")>(), writeApi: api.write }));
afterEach(() => { cleanup(); api.write.mockReset(); });

it("requires an explicit SKU selection and current reviewed digest before activation", async () => {
  const onEnabled = vi.fn().mockResolvedValue(undefined);
  const item = { sku_id: 7, style_code: "SIM-2202", internal_display_sku: "SIM-2202-Sand-M", standard_color: "Sand", standard_size: "M", attribution: null, after: { store_id: null, attribution: "PENDING" } };
  api.write.mockResolvedValueOnce({ digest: "a".repeat(64), items: [item], blockers: ["还有1个SKU待明确归属"], account_count: 8, default_store_id: 1 });
  const router = createMemoryRouter([{ path: "*", element: <AuthzGenerationProvider boundary={{ principalId: 1, roles: ["admin"], siteId: 1, siteConfigVersionId: 1 }} onRevoked={() => undefined}><StoreSetupPanel stores={[{ id: 1, display_name: "广州店", status: "active" }, { id: 2, display_name: "武汉店", status: "active" }]} onEnabled={onEnabled} /></AuthzGenerationProvider> }]);
  render(<RouterProvider router={router} />);
  await userEvent.click(screen.getByText("首次启用店铺"));
  await userEvent.click(screen.getByRole("button", { name: "核对配置与商品" }));
  expect(await screen.findByRole("table")).toHaveTextContent("归属待核");
  expect(screen.getByRole("button", { name: "确认启用范围" })).toBeDisabled();
  await userEvent.click(screen.getByRole("checkbox", { name: "选择 SIM-2202-Sand-M" }));
  await userEvent.selectOptions(screen.getByLabelText("所选SKU归属"), "2");
  await userEvent.click(screen.getByRole("button", { name: "设置所选 1 个SKU" }));
  expect(screen.getByRole("table")).toHaveTextContent("武汉店");
  expect(screen.getByRole("button", { name: "确认启用范围" })).toBeDisabled();
  api.write.mockResolvedValueOnce({ digest: "b".repeat(64), items: [{ ...item, after: { store_id: 2, attribution: "BOUND" } }], blockers: [], account_count: 8, default_store_id: 1 });
  await userEvent.click(screen.getByRole("button", { name: "核对配置与商品" }));
  await userEvent.click(await screen.findByRole("button", { name: "确认启用范围" }));
  const dialog = screen.getByRole("dialog", { name: "启用店铺范围" });
  expect(dialog).toHaveTextContent("库存数量、原订单和收发历史保持");
  api.write.mockResolvedValueOnce({ store_id: 1, revision: 2 });
  await userEvent.click(within(dialog).getByRole("button", { name: "启用店铺" }));
  await waitFor(() => expect(onEnabled).toHaveBeenCalledOnce());
  const last = api.write.mock.calls.at(-1);
  expect(last?.[0]).toBe("/api/admin/store-setup/activate");
  expect(last?.[1].body).toEqual({ assignments: [{ sku_id: 7, store_id: 2 }], expected_digest: "b".repeat(64) });
  expect(last?.[1].operationKey).toBeTruthy();
});


it("retains the activation body and operation key when the result is unknown", async () => {
  const onEnabled = vi.fn().mockResolvedValue(undefined);
  api.write.mockResolvedValueOnce({ digest: "c".repeat(64), items: [], blockers: [], account_count: 8, default_store_id: 1 });
  const router = createMemoryRouter([{ path: "*", element: <AuthzGenerationProvider boundary={{ principalId: 1, roles: ["admin"], siteId: 1, siteConfigVersionId: 1 }} onRevoked={() => undefined}><StoreSetupPanel stores={[{ id: 1, display_name: "广州店", status: "active" }]} onEnabled={onEnabled} /></AuthzGenerationProvider> }]);
  render(<RouterProvider router={router} />);
  await userEvent.click(screen.getByText("首次启用店铺"));
  await userEvent.click(screen.getByRole("button", { name: "核对配置与商品" }));
  await userEvent.click(await screen.findByRole("button", { name: "确认启用范围" }));
  api.write.mockRejectedValueOnce(new Error("Connection interrupted"));
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "启用店铺" }));
  expect(await screen.findByRole("button", { name: "核实原操作" })).toBeEnabled();
  const original = api.write.mock.calls.at(-1)?.[1];
  api.write.mockResolvedValueOnce({ store_id: 1, revision: 2 });
  await userEvent.click(screen.getByRole("button", { name: "核实原操作" }));
  await waitFor(() => expect(onEnabled).toHaveBeenCalledOnce());
  expect(api.write.mock.calls.at(-1)?.[1]).toEqual(original);
});
