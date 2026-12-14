import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ApiRequestError } from "../../api/client";
import { analysisFixture } from "./ProductDetailAnalysisView.fixtures";
import type { RecordsQuery, SalesRecords } from "./salesRecordsApi";
const api = vi.hoisted(() => ({ read: vi.fn(), fields: vi.fn() }));
vi.mock("./salesRecordsApi", () => ({ readSalesRecords: api.read }));
vi.mock("./salesAnalysisApi", () => ({ loadAnalysisFields: api.fields }));
vi.mock("../../app/AuthzGenerationContext", () => ({ useAuthzGeneration: () => ({ generation: 1 }) }));
import { SalesRecordsPanel } from "./SalesRecordsPanel";
const query: RecordsQuery = { from: "2026-11-23", to: "2026-11-29", sku_ids: ["11", "12"], return_basis: "report_date" };
const legacy = analysisFixture({ from: query.from, to: query.to }, "partial");
function response(q: RecordsQuery): SalesRecords {
  return { schema_version: "clsen-sales-records-v1", site_id: "1", site_code: "amazon_us", report_source_scope_id: "1", style_ids: [], sku_ids: ["11", "12"], report_type: q.report_type ?? "business_report", snapshot: "a".repeat(64), page: q.page ?? 1, page_size: 30, has_more: true, next_page: (q.page ?? 1) + 1, unmapped_sku_count: 0, platform_identity_state: "not_checked", provenance: legacy.provenance, source_report_coverage: legacy.source_report_coverage, observations: [{ report_type: q.report_type ?? "business_report", report_date: "2026-11-28", style_id: "501", style_code: "TEST-501", sku_id: "11", standard_color: "Black", standard_size: "M", source_key_id: `source-${q.page ?? 1}`, version_id: "2", reason_label: q.report_type === "return_report" ? "尺码偏小" : null, values: { sku: "TEST-B-M", child_asin: "TEST-ASIN", units_ordered: 12, quantity: 5, reason: "APPAREL_TOO_SMALL", sessions_total: 42 } }] };
}
function App() {
  const [type, setType] = useState<"business_report" | "return_report">("business_report");
  return <SalesRecordsPanel query={{ ...query, report_type: type }} onReportTypeChange={setType} />;
}
beforeEach(() => { api.read.mockReset().mockImplementation((q: RecordsQuery) => Promise.resolve(response(q))); api.fields.mockReset().mockResolvedValue({ fields: [{ report_type: "business_report", key: "sessions_total", source_header: "Sessions", access: "readable" }] }); });
it("reads exact multi-SKU records, withholds extra fields until asked and binds paging", async () => {
  render(<App />);
  await screen.findByRole("table", { name: "日报源记录" });
  expect(api.read).toHaveBeenCalledWith(expect.objectContaining({ sku_ids: ["11", "12"], report_type: "business_report" }), expect.any(AbortSignal));
  expect(api.fields).not.toHaveBeenCalled();
  expect(screen.queryByText("周期销量与退货")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "下一页记录" }));
  await waitFor(() => expect(api.read).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, expected_snapshot: "a".repeat(64) }), expect.any(AbortSignal)));
  fireEvent.click(screen.getByRole("button", { name: "更多源字段" }));
  expect(await screen.findByRole("columnheader", { name: "Sessions" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "退货日报" }));
  await waitFor(() => expect(api.read).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, report_type: "return_report", expected_snapshot: undefined }), expect.any(AbortSignal)));
  expect(await screen.findByText("尺码偏小")).toHaveAttribute("title", "APPAREL_TOO_SMALL");
});
it("stops stale paging, hides old rows and restarts only by explicit action", async () => {
  render(<App />); await screen.findByText("TEST-501");
  api.read.mockRejectedValueOnce(new ApiRequestError(409, "analytics_revision_conflict", "stale"));
  fireEvent.click(screen.getByRole("button", { name: "下一页记录" }));
  await screen.findByText("来源已变化，请重新读取第一页。");
  expect(screen.queryByText("TEST-501")).not.toBeInTheDocument();
  expect(api.read).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "重新读取第一页" }));
  await screen.findByText("TEST-501");
  expect(api.read).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, expected_snapshot: undefined }), expect.any(AbortSignal));
});
it("does not retry lost authorization or interpret no records as zero", async () => {
  api.read.mockResolvedValueOnce({ ...response(query), observations: [], has_more: false, next_page: null, unmapped_sku_count: 1 });
  render(<App />); await screen.findByText("当前范围没有可显示的有效记录");
  expect(screen.getByText(/无记录不等于零/)).toBeVisible();
  api.read.mockRejectedValueOnce(new ApiRequestError(403, "forbidden", "revoked"));
  fireEvent.click(screen.getByRole("button", { name: "退货日报" }));
  await screen.findByText("当前授权不可用，请恢复权限后重新读取。");
  expect(screen.queryByRole("button", { name: "重新读取第一页" })).not.toBeInTheDocument();
});
