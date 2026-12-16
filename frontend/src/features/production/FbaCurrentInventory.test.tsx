import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { FbaCurrentInventory } from "./FbaCurrentInventory";

const api = vi.hoisted(() => ({submit: vi.fn(), latest: null as object | null}));
vi.mock("./useProductionApi", () => ({useCommand: () => ({submit: api.submit, busy: false, unknown: false, feedback: null}), useLoad: () => ({value: {latest: api.latest, history: []}, current: true})}));
vi.mock("./FbaFileUpload", () => ({FbaFileUpload: ({saved}: {saved: (value: object) => void}) => <button onClick={() => saved({source_id: "a".repeat(64), snapshot_on: "2026-12-10", missing_skus: 1, excluded_rows: [], rows: [{sku_id: "11", seller_sku: "SIM-A", source_row: "2", available: "0", on_hand: null, reserved: null, unsellable: null}]})}>读取虚构报告</button>}));
beforeEach(() => {api.submit.mockClear();api.latest = null;});

it("shows an unavailable source rather than pretending the book is a live report", () => {
  render(<MemoryRouter><FbaCurrentInventory scopeId="7" canWrite={false} saved={vi.fn()} onGuard={vi.fn()}/></MemoryRouter>);
  expect(screen.getByText("尚未提供当前库存报告")).toBeVisible();
  expect(screen.queryByRole("button", {name: "读取虚构报告"})).not.toBeInTheDocument();
});

it("previews zero and unknown quantities and saves a report without a stock command", async () => {
  render(<MemoryRouter><FbaCurrentInventory scopeId="7" canWrite saved={vi.fn()} onGuard={vi.fn()}/></MemoryRouter>);
  await userEvent.click(screen.getByRole("button", {name: "读取虚构报告"}));
  expect(screen.getAllByText("未提供")).toHaveLength(3);
  expect(screen.getByRole("button", {name: "保存库存报告"})).toBeDisabled();
  await userEvent.type(screen.getByRole("textbox", {name: "报告核对说明"}), "SIM official report");
  await userEvent.click(screen.getByRole("checkbox", {name: /已核对店铺、报告日期和数量/}));
  await userEvent.click(screen.getByRole("button", {name: "保存库存报告"}));
  expect(api.submit).toHaveBeenCalledWith("/api/production/fba/commands/inventory-report", expect.objectContaining({scope_id: "7", expected_latest_id: "0", report_confirmed: true}));
});
