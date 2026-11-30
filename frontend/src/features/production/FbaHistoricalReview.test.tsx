import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { FbaHistoricalReview } from "./FbaHistoricalReview";
import type { FbaBatch, FbaDecision, FbaRow } from "./fbaTypes";

const api = vi.hoisted(() => ({submit: vi.fn<(path: string, body: {decisions: FbaDecision[]}) => void>()}));
vi.mock("./useProductionApi", () => ({useCommand: () => ({submit: api.submit, busy: false, unknown: false, feedback: null})}));
const source = {source_id: "a".repeat(64), source_row: "210", snapshot_on: "2026-11-04", opening_units: "10", received_units: "0", review_available: true, basis_label: "已核实的账面推算未包含接收", snapshots: [{id: "7", revision: "2", business_date: "2026-11-21", reason: "SIM projection"}], excluded_snapshots: [{id: "7", revision: "2"}], correction_candidates: []};
const row: FbaRow = {source_row: 2, raw: {MSKU: "SIM-A", "Reference ID": "SIM-FBA"}, fingerprint: "f".repeat(64), quantity: "6", occurred_at: "2026-11-17T00:00:00-08:00", business_date: "2026-11-17", same_file_candidates: [], identity: {sku_id: "10", tracked: true}, existing_candidates: [], bindings: [], historical_source_candidate: source};
function batch(rows: FbaRow[]): FbaBatch { return {id: "3", scope_id: "2", filename: "SIM.csv", revision: "1", status: "DRAFT", digest: "d".repeat(64), rows, issues: [], decisions: [], resolved: [], history: []}; }
beforeEach(() => vi.clearAllMocks());

it("requires explicit coverage review and keeps an unknown baseline pending", async () => {
  const unknown = {...row, source_row: 3, raw: {MSKU: "SIM-UNKNOWN"}, historical_source_candidate: {...source, review_available: false, excluded_snapshots: [], basis_label: "库存基准尚未核实"}};
  render(<FbaHistoricalReview batch={batch([row, unknown])} disabled={false} saved={vi.fn()} onGuardChange={vi.fn()}/>);
  await userEvent.click(screen.getByRole("button", {name: "核对历史在途接收"}));
  expect(screen.getByRole("checkbox", {name: "历史接收 SIM-UNKNOWN"})).toBeDisabled();
  const save = screen.getByRole("button", {name: "保存 1 行 · 6 件核对草稿"});
  expect(save).toBeDisabled();
  await userEvent.type(screen.getByRole("textbox", {name: "核对依据"}), "SIM packing and projection verified");
  expect(save).toBeDisabled();
  await userEvent.click(screen.getByRole("checkbox", {name: /已核实所选接收/}));
  await userEvent.click(save);
  expect(api.submit).toHaveBeenCalledTimes(1);
  const body = api.submit.mock.calls[0]![1];
  expect(body.decisions[0]).toMatchObject({historical_receipt: true, historical_source: {source_id: source.source_id, excluded_snapshots: source.excluded_snapshots, not_included_confirmed: true}});
  expect(body.decisions[1]).toEqual({source_row: "3", decision: "PENDING"});
  expect(api.submit.mock.calls[0]![0]).toContain("batch-save");
});

it("preserves a signed correction and the explicit original receipt", async () => {
  const correction = {...row, quantity: "-1", historical_source_candidate: {...source, correction_candidates: [{event_id: "20", event_key: "SIM-original-receipt", units: "6", business_date: "2026-11-17"}]}};
  const unrelated = {...row, source_row: 3};
  delete unrelated.historical_source_candidate;
  render(<FbaHistoricalReview batch={batch([correction,unrelated])} disabled={false} saved={vi.fn()} onGuardChange={vi.fn()}/>);
  await userEvent.click(screen.getByRole("button", {name: "核对历史在途接收"}));
  expect(screen.getByText(/1行 \/ -1件，1行待核/)).toBeInTheDocument();
  expect(screen.getByText("更正原接收 #20")).toBeInTheDocument();
  await userEvent.type(screen.getByRole("textbox", {name: "核对依据"}), "SIM negative receipt correction");
  await userEvent.click(screen.getByRole("checkbox", {name: /已核实所选接收/}));
  await userEvent.click(screen.getByRole("button", {name: "保存 1 行 · -1 件核对草稿"}));
  expect(api.submit.mock.calls[0]![1].decisions[0]!.correction_of).toBe("SIM-original-receipt");
});
