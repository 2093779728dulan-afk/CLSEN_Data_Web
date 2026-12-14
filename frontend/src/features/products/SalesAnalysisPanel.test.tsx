import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../../api/client";
import { analysisFixture } from "./ProductDetailAnalysisView.fixtures";
const api = vi.hoisted(() => ({ load: vi.fn(), fields: vi.fn(), preview: vi.fn() }));
vi.mock("./salesAnalysisApi", () => ({ loadSalesAnalysis: api.load, loadAnalysisFields: api.fields, loadSalesPreview: api.preview }));
vi.mock("../../app/AuthzGenerationContext", () => ({ useAuthzGeneration: () => ({ generation: 1 }) }));
import { SalesAnalysisPanel } from "./SalesAnalysisPanel";
const query = { from: "2026-11-23", to: "2026-11-29", grain: "week" as const, dimension: "total" as const };
const sample = analysisFixture(query, "partial");
describe("SalesAnalysisPanel", () => {
  beforeEach(() => { api.load.mockReset().mockResolvedValue(sample); api.fields.mockReset().mockResolvedValue({ fields: [] }); api.preview.mockReset().mockResolvedValue({ summary: { values: { units: 12, returns: 14 } } }); });
  it("shows weekly quantities and reason totals while auxiliary/source/preview stay on demand", () => {
    render(<SalesAnalysisPanel styleId="501" query={query} value={sample} />);
    expect(api.load).not.toHaveBeenCalled(); expect(api.preview).not.toHaveBeenCalled();
    const table = screen.getByRole("region", { name: "退货原因汇总" });
    expect(within(table).getAllByText("尺码偏小")).toHaveLength(1);
    expect(within(table).getByText("5")).toBeVisible(); expect(within(table).getByText("7")).toBeVisible();
    expect(screen.getByText(/经营 6\/7 天/)).toBeVisible();
    expect(screen.queryByText(/销售额|平均单价|US\$/)).not.toBeInTheDocument();
    expect(screen.queryByText("辅助日报指标")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "原始代码" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Agent 数据仅预览/)).not.toBeInTheDocument();
  });
  it("keeps coverage visible and opens the complete rules and missing dates only on demand", () => {
    render(<SalesAnalysisPanel styleId="501" query={query} value={sample} />);
    expect(screen.getByLabelText("日报覆盖与完整性")).toHaveTextContent("经营 6/7 天");
    expect(screen.queryByText(/原因占比不代表销售批次最终退货率/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "统计口径与来源" }));
    const dialog = screen.getByRole("dialog", { name: "统计口径与来源" });
    expect(dialog).toHaveTextContent("原因占比不代表销售批次最终退货率");
    expect(dialog).toHaveTextContent(sample.snapshot);
    expect(dialog).toHaveTextContent("不会发送至外部 Agent");
    expect(dialog).toHaveTextContent("日报源字段按页读取");
    expect(api.preview).not.toHaveBeenCalled();
    expect(api.load).not.toHaveBeenCalled();
  });
  it("reads the actual server projection with the current snapshot and selected shape", async () => {
    render(<SalesAnalysisPanel styleId="501" query={query} value={sample} />);
    fireEvent.click(screen.getByRole("button", { name: "查看 Agent 可读取的数据" }));
    await waitFor(() => expect(api.preview).toHaveBeenCalledWith("501", expect.objectContaining({ result_view: "summary", grain: "week", expected_snapshot: sample.snapshot, include_auxiliary: false }), expect.any(AbortSignal)));
    fireEvent.change(screen.getByRole("combobox", { name: "数据形式" }), { target: { value: "trend" } });
    await waitFor(() => expect(api.preview).toHaveBeenLastCalledWith("501", expect.objectContaining({ result_view: "trend" }), expect.any(AbortSignal)));
  });
  it("retries source failures and binds the original snapshot while paging", async () => {
    api.load.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ...sample, has_more: true, next_page: 2 });
    render(<SalesAnalysisPanel styleId="501" query={query} value={sample} />);
    fireEvent.click(screen.getByRole("button", { name: "查看日报源字段" }));
    fireEvent.click(await screen.findByRole("button", { name: "重新读取源字段" }));
    const next = await screen.findByRole("button", { name: "下一页源字段" });
    await waitFor(() => expect(next).toBeEnabled()); fireEvent.click(next);
    await waitFor(() => expect(api.load).toHaveBeenLastCalledWith("501", expect.objectContaining({ page: 2, expected_snapshot: sample.snapshot, include_source_fields: true }), expect.any(AbortSignal)));
  });
  it("rejects source rows from a newer publication instead of mixing them into the page", async () => {
    api.load.mockResolvedValueOnce({ ...sample, provenance: { ...sample.provenance, return_dedup_snapshot_id: "changed" } });
    render(<SalesAnalysisPanel styleId="501" query={query} value={sample} />);
    fireEvent.click(screen.getByRole("button", { name: "查看日报源字段" }));
    expect(await screen.findByText(/来源版本已变化/)).toBeVisible();
    expect(screen.queryByRole("region", { name: "日报源字段" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重新读取源字段" })).not.toBeInTheDocument();
  });
  it("stops stale-version preview without showing old facts or automatic retry", async () => {
    api.preview.mockRejectedValueOnce(new ApiRequestError(409, "analytics_revision_conflict", "changed"));
    render(<SalesAnalysisPanel styleId="501" query={query} value={sample} />);
    fireEvent.click(screen.getByRole("button", { name: "查看 Agent 可读取的数据" }));
    expect(await screen.findByText(/来源版本已变化/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "重试预览" })).not.toBeInTheDocument();
    expect(api.preview).toHaveBeenCalledTimes(1);
  });
});
