import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { ApiRequestError } from "../../api/client";
import type { ReportQuery, ReportRanking, SalesReport } from "./salesReportsApi";
import { SalesReturnRankingDialog } from "./SalesReturnRankingDialog";

const api = vi.hoisted(() => ({ read: vi.fn<(query: Partial<ReportQuery>, signal?: AbortSignal) => Promise<ReportRanking>>(), refresh: vi.fn() }));
vi.mock("./salesReportsApi", () => ({ readReportRanking: api.read }));
const value = { source_reference: "a".repeat(64), query: { cycle: "month", anchor_date: "2026-11-10", as_of: "2026-12-06", dimension: "style", return_basis: "report_date" } } as SalesReport;
function pageData(page = 1): ReportRanking {
  return { schema_version: "clsen-sales-report-ranking-v1", site_id: "1", report_source_scope_id: "1", source_reference: value.source_reference!, snapshot: "b".repeat(64),
    window: { period_id: "2026-11", label: "2026-11", from_date: "2026-11-01", to_date: "2026-11-30", calendar_to_date: "2026-11-30", is_open: false, is_full_calendar_period: true }, ranking_by: "returns", reason_code: null, page, page_size: 25, total_items: 26, excluded_count: 7, has_more: page === 1, next_page: page === 1 ? 2 : null,
    items: Array.from({ length: page === 1 ? 25 : 1 }, (_, i) => ({ entity_id: `sku:${(page - 1) * 25 + i + 1}`, style_id: "23", style_code: "3104", sku_id: String((page - 1) * 25 + i + 1), standard_color: "Bright White", standard_size: "M", quantity: i, total_returns: i, is_partial: i === 1, return_reasons: i ? [{ code: "A", label: "尺码偏小", quantity: i, label_status: "mapped", share_of_observed_returns: "1" }] : [] })) };
}
beforeEach(() => { api.read.mockReset().mockImplementation(q => Promise.resolve(pageData(q.page))); api.refresh.mockReset(); });
function Harness({ initialPage = 1, reason, includeRatio = false, metric = "returns" }: { initialPage?: number; reason?: { code: string | null; label: string }; includeRatio?: boolean; metric?: "units" | "returns" }) {
  const [page, setPage] = useState(initialPage);
  return <MemoryRouter><SalesReturnRankingDialog value={includeRatio ? { ...value, query: { ...value.query, include_return_sales_ratio: true } } : value} metric={metric} page={page} onPageChange={setPage} reason={reason} onClose={() => {}} onRefresh={api.refresh} analysisTo={item => `/products/${item.style_id}?sku_id=${item.sku_id}`} dailyTo={item => `/products/daily?sku_ids=${item.sku_id}`} reportUrl="/products/reports?return_ranking=returns&ranking_page=2" /></MemoryRouter>;
}
it("reuses the paged ranking for reverse sales discovery and keeps unknown returns distinct", async () => {
  const data = pageData();data.items[0]!.total_returns = null;
  api.read.mockResolvedValue(data);render(<Harness metric="units" />);
  const table = await screen.findByRole("table", { name: "完整销量排行" });
  expect(api.read).toHaveBeenCalledWith(expect.objectContaining({ ranking_by: "units" }), expect.any(AbortSignal));
  expect(within(table).getByRole("columnheader", { name: "销量（件）" })).toBeVisible();
  expect(within(table).getAllByRole("row")[1]).toHaveTextContent("—");
  expect(within(table).queryByRole("columnheader", { name: "主要原因" })).not.toBeInTheDocument();
});
it("shows server ratios including undefined and above 100 percent on the full returns ranking", async () => {
  const data = pageData();
  data.items[0]!.return_sales_ratio = { value: null, units: 0, returns: 0, is_partial: false, null_reason: "zero_sales" };
  data.items[1]!.return_sales_ratio = { value: "1.500000", units: 2, returns: 3, is_partial: true, null_reason: null };
  api.read.mockResolvedValue(data);render(<Harness includeRatio />);
  const table = await screen.findByRole("table", { name: "完整退货排行" });
  expect(within(table).getByRole("columnheader", { name: "同期退销比" })).toBeVisible();
  const rows = within(table).getAllByRole("row");
  expect(rows[1]).toHaveTextContent("—");expect(rows[2]).toHaveTextContent("150.00%*");
  expect(api.read).toHaveBeenCalledWith(expect.objectContaining({ include_return_sales_ratio: true, return_basis: "report_date" }), expect.any(AbortSignal));
});
it("does not label a single-reason ranking as the overall return sales ratio", async () => {
  render(<Harness includeRatio reason={{ code: "A", label: "尺码偏小" }} />);
  await screen.findByRole("table", { name: "完整退货排行" });
  expect(screen.queryByRole("columnheader", { name: "同期退销比" })).not.toBeInTheDocument();
});
it("reads one snapshot-bound page at a time and retains tail rows and real zero", async () => {
  render(<Harness />);const table = await screen.findByRole("table", { name: "完整退货排行" });
  expect(within(table).getAllByRole("row")).toHaveLength(26);
  expect(within(table).getAllByRole("row")[1]).toHaveTextContent("0无退货");
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  await waitFor(() => expect(screen.getByText("第 2 / 2 页 · 共 26 款")).toBeVisible());
  expect(api.read.mock.calls.map(call => call[0].page)).toEqual([1, 2]);
  expect(api.read).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, expected_source: "a".repeat(64), expected_snapshot: "b".repeat(64) }), expect.any(AbortSignal));
  expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
  expect(screen.getByRole("link", { name: "查看 3104 Bright White / M 颜色 / 尺码分析" })).toHaveAttribute("href", "/products/23?sku_id=26");
  const daily = screen.getByRole("link", { name: "查看 3104 Bright White / M 日报" });
  expect(daily).toHaveAttribute("href", "/products/daily?sku_ids=26");
  expect(daily).toHaveAttribute("title", "查看 3104 Bright White / M 日报");
  expect(daily.textContent).toBe("");
});
it("restores a later page by obtaining its cursor first", async () => {
  render(<Harness initialPage={2} />);await screen.findByText("第 2 / 2 页 · 共 26 款");
  expect(api.read.mock.calls.map(call => call[0].page)).toEqual([1, 2]);
});
it.each([null, ""])("preserves the raw reason selector %s", async code => {
  render(<Harness reason={{ code, label: "未说明原因" }} />);await screen.findByRole("table", { name: "完整退货排行" });
  expect(api.read).toHaveBeenCalledWith(expect.objectContaining({ ranking_by: "reason", reason_code: code }), expect.any(AbortSignal));
  expect(screen.getByRole("columnheader", { name: "该原因（件）" })).toBeVisible();
});
it("replaces stale rows with a source conflict and refresh action", async () => {
  api.read.mockRejectedValue(new ApiRequestError(409, "analytics_revision_conflict", "changed"));
  render(<Harness />);await screen.findByText("来源已变化，请刷新报告。");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "刷新报告" }));expect(api.refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "重新读取" })).not.toBeInTheDocument();
});
it("recovers an explicit read failure and does not show old rows after authorization failure", async () => {
  api.read.mockRejectedValueOnce(new ApiRequestError(503, "unavailable", "failed"));
  render(<Harness />);await screen.findByText("完整排行读取失败，请重试。");
  fireEvent.click(screen.getByRole("button", { name: "重新读取" }));await screen.findByRole("table", { name: "完整退货排行" });
  api.read.mockRejectedValueOnce(new ApiRequestError(403, "forbidden", "revoked"));
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));await screen.findByText("当前授权不可用，请重新登录或恢复权限。");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();expect(screen.queryByRole("button", { name: "重新读取" })).not.toBeInTheDocument();
});
it("keeps secondary reasons collapsed until requested", async () => {
  const data = pageData();data.items[0]!.return_reasons = [{ code: "A", label: "尺码偏小", quantity: 2, label_status: "mapped", share_of_observed_returns: "0.67" }, { code: "B", label: "不再需要", quantity: 1, label_status: "mapped", share_of_observed_returns: "0.33" }];
  api.read.mockResolvedValue(data);render(<Harness />);await screen.findByRole("table", { name: "完整退货排行" });
  const button = screen.getByRole("button", { name: "查看其他1项退货原因" });
  expect(button).toHaveTextContent("+1");expect(button).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("不再需要")).not.toBeVisible();
  fireEvent.click(button);expect(button).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("不再需要")).toBeVisible();expect(button).toHaveTextContent("收起");
  fireEvent.click(button);expect(screen.getByText("不再需要")).not.toBeVisible();
  expect(screen.queryByText("展开")).not.toBeInTheDocument();
});
