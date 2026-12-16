import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { FbaTransitCoverage } from "./FbaTransitCoverage";

const api = vi.hoisted(() => ({ submit: vi.fn(), history: [] as object[] }));
vi.mock("./useProductionApi", () => ({
  useCommand: () => ({ submit: api.submit, busy: false, unknown: false, feedback: null }),
  useLoad: () => ({value: {source_id: "a".repeat(64), scope_id: "1", business_today: "2026-12-10", rows: [{sku_id: "10", sku_label: "SIM-A", source_row: "2", units: "10", received_units: "4", remaining_units: "6", snapshot_on: "2026-11-04"}], history: api.history}}),
}));
beforeEach(() => {api.submit.mockReset(); api.history = [];});
function mount(canWrite = true) {render(<FbaTransitCoverage scopeId="1" canWrite={canWrite} refresh={0} saved={vi.fn()} onGuardChange={vi.fn()}/>);}

it("previews only remaining units and requires explicit no-stock confirmation", async () => {
  mount();
  await userEvent.type(screen.getByRole("textbox", {name: "SIM-A本次核销"}), "7");
  await userEvent.type(screen.getByRole("textbox", {name: "已计入库存的依据"}), "SIM already in stock");
  expect(screen.getByRole("button", {name: "预览核销"})).toBeDisabled();
  await userEvent.clear(screen.getByRole("textbox", {name: "SIM-A本次核销"}));
  await userEvent.click(screen.getByRole("button", {name: "填写全部剩余核销量"}));
  await userEvent.click(screen.getByRole("button", {name: "预览核销"}));
  expect(screen.getByText(/共 6 件；库存变化：0 件/)).toBeVisible();
  expect(api.submit).not.toHaveBeenCalled();
  expect(screen.getByRole("button", {name: "确认仅核销在途"})).toBeDisabled();
  await userEvent.click(screen.getByRole("checkbox", {name: /已核实这些数量已计入/}));
  await userEvent.click(screen.getByRole("button", {name: "确认仅核销在途"}));
  expect(api.submit).toHaveBeenCalledWith("/api/production/fba/commands/transit-settle", expect.objectContaining({included_confirmed: true, lines: [{sku_id: "10", source_row: "2", units: "6", expected_settled: "4"}]}));
});

it("keeps the original coverage reference when reversing and shows read-only history", async () => {
  api.history = [{id: "8", sku_id: "10", units: "4", business_date: "2026-11-21", evidence: "SIM covered", actor_name: "SIM manager", reversal_of: null, reversed_by: null}];
  mount();
  await userEvent.click(screen.getByText("历史核销记录（1）"));
  await userEvent.click(screen.getByRole("button", {name: "撤销核销 #8"}));
  await userEvent.type(screen.getByRole("textbox", {name: "撤销依据"}), "SIM mistaken allocation");
  await userEvent.click(screen.getByRole("button", {name: "预览核销"}));
  await userEvent.click(screen.getByRole("checkbox", {name: /已核实本次只撤销/}));
  await userEvent.click(screen.getByRole("button", {name: "确认撤销核销"}));
  expect(api.submit).toHaveBeenCalledWith("/api/production/fba/commands/transit-reverse", expect.objectContaining({lines: [{sku_id: "10", source_row: "2", units: "4", expected_settled: "4", coverage_id: "8"}]}));
});

it("does not expose write controls to a viewer", () => {
  mount(false);
  expect(screen.getByRole("table", {name: "已计入库存核销明细"})).toBeVisible();
  expect(screen.queryByRole("button", {name: "预览核销"})).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});
