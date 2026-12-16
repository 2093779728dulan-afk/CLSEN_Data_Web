import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ApiRequestError } from "../../api/client";
import type { components } from "../../api/generated";
import type { SalesReport } from "./salesReportsApi";
import { ReturnCommentsDialog } from "./ReturnCommentsDialog";

const api = vi.hoisted(() => ({ read: vi.fn(), generation: 1 }));
vi.mock("../../api/client", async original => ({ ...await original<typeof import("../../api/client")>(), requestApi: api.read }));
vi.mock("../../app/AuthzGenerationContext", () => ({ useAuthzGeneration: () => ({ generation: api.generation }) }));
const value = { query: { style_ids: ["1"], dimension: "sku", return_basis: "report_date" }, current_period_id: "current", periods: [{ window: { period_id: "current", from_date: "2026-07-01", to_date: "2026-09-30" } }] } as SalesReport;
type Result = components["schemas"]["ReturnCommentsResponse"];
function response(url: string): Result {
  const p = new URL(url, "http://127.0.0.1").searchParams;
  const view = p.get("view") ?? "summary", page = Number(p.get("page") ?? 1), offset = Number(p.get("text_offset") ?? 0);
  return { site_id: "1", site_code: "synthetic", report_source_scope_id: "1", source_versions: {}, limitations: [], query: { view, page, from_date: "2026-07-01", to_date: "2026-09-30" } as Result["query"], snapshot: "a".repeat(64), can_read_text: true, missing_return_dates: [], unmapped_sku_count: 0, platform_identity_state: "not_checked",
    summary: { valid_records: 200, return_units: 240, with_comment_records: 150, with_comment_units: 190, without_comment_records: 50 },
    items: view === "summary" ? [] : [{ source_key_id: "10", version_id: "2", report_date: "2026-09-01", style_id: "1", style_code: "DEMO", sku_id: "11", standard_color: "White", standard_size: "XS", reason_code: "APPAREL_TOO_SMALL", reason_label: "尺码偏小", quantity: 2, text: view === "previews" ? "synthetic preview" : `synthetic detail ${offset}`, text_offset: offset, total_chars: 20000, text_truncated: true, next_text_offset: offset + 2048 }],
    has_more: true, next_page: page < 3 ? page + 1 : null, next_offset: page * 10, budget_exhausted: page === 3,
  } as Result;
}
beforeEach(() => { api.generation = 1;api.read.mockReset().mockImplementation((url: string) => Promise.resolve(response(url))); });

it("reads only metadata until asked, then serial pages and explicit body chunks within budgets", async () => {
  render(<ReturnCommentsDialog value={value} onClose={() => {}} />);
  await screen.findByText("150 条");expect(api.read).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("synthetic preview")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "查看备注预览" }));
  await screen.findByText("synthetic preview");
  fireEvent.click(screen.getByRole("button", { name: "下一页备注" }));
  await screen.findByText("已读取第 2 页 · 每页最多10条");
  fireEvent.click(screen.getByRole("button", { name: "下一页备注" }));
  await screen.findByText(/仍有备注未读取/);expect(screen.getByRole("button", { name: "下一页备注" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "读取正文" }));
  for (let i = 0; i < 5; i++) {
    await screen.findByText(`synthetic detail ${i * 2048}`);
    if (i < 4) fireEvent.click(screen.getByRole("button", { name: "继续读取正文" }));
  }
  expect(screen.getByRole("button", { name: "继续读取正文" })).toBeDisabled();
  expect(api.read.mock.calls.filter(([url]) => String(url).includes("view=detail"))).toHaveLength(5);
});

it("retains the focused SKU, actual period and raw empty reason selector", async () => {
  const focused = { style_id: "1", style_code: "DEMO", sku_id: "11", standard_color: "White", standard_size: "XS" } as SalesReport["entities"][number];
  render(<ReturnCommentsDialog value={value} focused={focused} reasonCode="" onClose={() => {}} />);
  await screen.findByText("150 条");
  const p = new URL(String(api.read.mock.calls[0]![0]), "http://127.0.0.1").searchParams;
  expect(p.get("sku_ids")).toBe("11");expect(p.has("style_ids")).toBe(false);
  expect(p.get("filter_reason")).toBe("true");expect(p.get("reason_code")).toBe("");
  expect(p.get("from_date")).toBe("2026-07-01");expect(p.get("to_date")).toBe("2026-09-30");
});

it("keeps viewer content metadata-only and does not issue a body request", async () => {
  api.read.mockImplementation((url: string) => Promise.resolve({ ...response(url), can_read_text: false }));
  render(<ReturnCommentsDialog value={value} onClose={() => {}} />);
  await screen.findByText("当前账号可查看备注覆盖，正文需管理员或数据管理员权限。");
  expect(screen.queryByRole("button", { name: "查看备注预览" })).not.toBeInTheDocument();expect(api.read).toHaveBeenCalledTimes(1);
});

it("recovers explicit failures and restarts rather than mixing stale notes", async () => {
  api.read.mockRejectedValueOnce(new ApiRequestError(503, "unavailable", "failed"));
  render(<ReturnCommentsDialog value={value} onClose={() => {}} />);
  await screen.findByText("备注读取失败，请重试。");fireEvent.click(screen.getByRole("button", { name: "重新读取备注" }));
  await screen.findByText("150 条");
  api.read.mockRejectedValueOnce(new ApiRequestError(409, "analytics_revision_conflict", "changed"));
  fireEvent.click(screen.getByRole("button", { name: "查看备注预览" }));await screen.findByText("来源或范围已变化，请重新读取概况。");
  fireEvent.click(screen.getByRole("button", { name: "重新读取概况" }));await screen.findByText("150 条");
  expect(api.read.mock.lastCall?.[0]).toContain("view=summary");expect(api.read.mock.lastCall?.[0]).not.toContain("expected_snapshot");
});

it("purges loaded text on an authorization generation change", async () => {
  const rendered = render(<ReturnCommentsDialog value={value} onClose={() => {}} />);
  await screen.findByText("150 条");fireEvent.click(screen.getByRole("button", { name: "查看备注预览" }));await screen.findByText("synthetic preview");
  api.generation = 2;rendered.rerender(<ReturnCommentsDialog value={value} onClose={() => {}} />);
  await waitFor(() => expect(screen.queryByText("synthetic preview")).not.toBeInTheDocument());await screen.findByText("150 条");
});

it("links a note back to its explicit style and SKU without reading its full text", async () => {
  render(<MemoryRouter><ReturnCommentsDialog value={value} reportUrl="/products/reports?cycle=quarter" analysisTo={item => `/products/${item.style_id}?sku_id=${item.sku_id}&from=2026-07-01&to=2026-09-30`} onClose={() => {}} /></MemoryRouter>);
  await screen.findByText("150 条");fireEvent.click(screen.getByRole("button", { name: "查看备注预览" }));
  const link = await screen.findByRole("link", { name: "查看 DEMO White / XS 分析" });
  const target = new URL(link.getAttribute("href")!, "http://local");
  expect(target.pathname).toBe("/products/1");expect(target.searchParams.get("sku_id")).toBe("11");
  expect(target.searchParams.get("from")).toBe("2026-07-01");expect(target.searchParams.get("to")).toBe("2026-09-30");
  expect(api.read.mock.calls.some(([url]) => String(url).includes("view=detail"))).toBe(false);
});
