import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../../api/client";
import type { AnalysisQuery, SalesAnalysis } from "./salesAnalysisApi";
import { analysisFixture } from "./ProductDetailAnalysisView.fixtures";
const api = vi.hoisted(() => ({ load: vi.fn(), preview: vi.fn(), fields: vi.fn(), generation: 1 }));
vi.mock("./salesAnalysisApi", () => ({ loadSalesAnalysis: api.load, loadSalesPreview: api.preview, loadAnalysisFields: api.fields }));
vi.mock("../../app/AuthzGenerationContext", () => ({ useAuthzGeneration: () => ({ generation: api.generation }) }));
import { ProductDetailPage } from "./ProductDetailPage";
function Destination() { const location = useLocation(); return <output>{JSON.stringify({ search: location.search, state: location.state as unknown })}</output>; }
function show(entry: string | { pathname: string; state: unknown } = "/products/501?from=2026-11-23&to=2026-11-29") {
  return render(<MemoryRouter initialEntries={[entry]}><Routes><Route path="/products/:style_id" element={<ProductDetailPage today="2026-12-02" />} /><Route path="/products" element={<Destination />} /></Routes></MemoryRouter>);
}
beforeEach(() => { api.generation = 1; api.load.mockReset().mockImplementation((_style: string, query: AnalysisQuery) => Promise.resolve(analysisFixture(query, "partial"))); });
describe("ProductDetailPage quantity reconciliation", () => {
  it("opens group reasons without rereading facts and restores the group after SKU drill", async () => {
    show("/products/501?from=2026-11-23&to=2026-11-29&dimension=color&return_basis=report_date");
    await screen.findByRole("heading", { name: "标准轻量夹克", level: 1 });
    const initial = api.load.mock.calls.length;
    fireEvent.click(screen.getAllByRole("button", { name: /查看 .* 原因与规格/ })[0]!);
    const dialog = await screen.findByRole("dialog", { name: "分组退货原因与规格" });
    expect(dialog).toHaveTextContent("当前颜色，跨尺码");
    expect(api.load).toHaveBeenCalledTimes(initial);
    fireEvent.click(screen.getByRole("button", { name: "红色 · S" }));
    await waitFor(() => expect(api.load).toHaveBeenLastCalledWith("501", expect.objectContaining({ sku_id: "11", dimension: "sku" }), expect.any(AbortSignal)));
    fireEvent.click(await screen.findByRole("link", { name: "返回分组分析" }));
    expect(await screen.findByRole("dialog", { name: "分组退货原因与规格" })).toHaveTextContent("当前颜色，跨尺码");
  });
  it("loads one weekly response directly and hides all financial statistics", async () => {
    show();
    expect(await screen.findByRole("heading", { name: "标准轻量夹克", level: 1 })).toBeVisible();
    expect(api.load).toHaveBeenCalledTimes(1);
    expect(api.load).toHaveBeenCalledWith("501", expect.objectContaining({ grain: "week", dimension: "total" }), expect.any(AbortSignal));
    expect(screen.getByText(/经营 6\/7 天/)).toBeVisible();
    expect(screen.queryByText(/销售额|平均单价|金额币种/)).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "分析范围" })).toHaveValue("");
  });
  it("keeps selections in the URL for reload and refresh", async () => {
    show("/products/501?from=2026-11-23&to=2026-11-29&grain=month&dimension=sku&sku_id=11");
    await screen.findByRole("heading", { name: "标准轻量夹克", level: 1 });
    expect(screen.getByRole("combobox", { name: "趋势分组" })).toHaveValue("month");
    expect(screen.getByRole("combobox", { name: "拆分维度" })).toHaveValue("sku");
    expect(screen.getByRole("combobox", { name: "分析范围" })).toHaveValue("11");
    fireEvent.click(screen.getByRole("button", { name: "刷新经营数据" }));
    await waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));
    expect(api.load).toHaveBeenLastCalledWith("501", expect.objectContaining({ sku_id: "11", grain: "month", dimension: "sku" }), expect.any(AbortSignal));
  });
  it("composes rapid scope edits before the router commits", async () => {
    show(); await screen.findByRole("heading", { name: "标准轻量夹克", level: 1 });
    act(() => {
      fireEvent.change(screen.getByRole("combobox", { name: "分析范围" }), { target: { value: "11" } });
      fireEvent.change(screen.getByRole("combobox", { name: "趋势分组" }), { target: { value: "month" } });
    });
    await waitFor(() => expect(api.load).toHaveBeenLastCalledWith("501", expect.objectContaining({ sku_id: "11", grain: "month" }), expect.any(AbortSignal)));
  });
  it("hides previous SKU facts during loading and allows coarser-grain recovery", async () => {
    show(); await screen.findByRole("region", { name: "退货原因汇总" });
    let finish!: (value: SalesAnalysis) => void;
    api.load.mockImplementationOnce(() => new Promise<SalesAnalysis>(resolve => { finish = resolve; }));
    fireEvent.change(screen.getByRole("combobox", { name: "分析范围" }), { target: { value: "11" } });
    await waitFor(() => expect(screen.queryByRole("region", { name: "退货原因汇总" })).not.toBeInTheDocument());
    await waitFor(() => expect(finish).toBeDefined());
    finish(analysisFixture({ from: "2026-11-23", to: "2026-11-29", sku_id: "11" }));
    await screen.findByRole("region", { name: "退货原因汇总" });
    api.load.mockRejectedValueOnce(new ApiRequestError(422, "analytics_response_too_large", "large"));
    fireEvent.change(screen.getByRole("combobox", { name: "趋势分组" }), { target: { value: "day" } });
    expect(await screen.findByText(/本次结果较大/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "按原条件重试" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "趋势分组" }), { target: { value: "month" } });
    await screen.findByRole("region", { name: "退货原因汇总" });
    expect(screen.getByRole("combobox", { name: "分析范围" })).toHaveValue("11");
  });
  it("preserves source ledger filters and focus when returning", async () => {
    show({ pathname: "/products/501", state: { focusId: "style-501", ledgerUrl: "?search=10001&from=2026-11-23&to=2026-11-29" } });
    await screen.findByRole("heading", { name: "标准轻量夹克", level: 1 });
    fireEvent.change(screen.getByRole("combobox", { name: "拆分维度" }), { target: { value: "size" } });
    await waitFor(() => expect(api.load).toHaveBeenLastCalledWith("501", expect.objectContaining({ dimension: "size" }), expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("link", { name: "经营数据核对" }));
    expect(screen.getByRole("status")).toHaveTextContent(JSON.stringify({ search: "?search=10001&from=2026-11-23&to=2026-11-29", state: { restoreFocus: "style-501" } }));
  });
  it("retries ordinary failure and stops on lost authorization", async () => {
    api.load.mockRejectedValueOnce(new Error("offline")); show();
    fireEvent.click(await screen.findByRole("button", { name: "按原条件重试" }));
    await screen.findByRole("heading", { name: "标准轻量夹克", level: 1 });
    api.load.mockRejectedValueOnce(new ApiRequestError(401, "unauthenticated", "expired"));
    fireEvent.click(screen.getByRole("button", { name: "刷新经营数据" }));
    expect(await screen.findByText(/当前授权已失效/)).toBeVisible();
    expect(screen.queryByRole("region", { name: "退货原因汇总" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "按原条件重试" })).not.toBeInTheDocument();
  });
  it("returns to the originating graphical report after changing the detail view", async () => {
    show({ pathname: "/products/501", state: { reportUrl: "/products?cycle=quarter&comparison=year_over_year&sku_ids=11" } });
    await screen.findByRole("heading", { name: "标准轻量夹克", level: 1 });
    fireEvent.change(screen.getByRole("combobox", { name: "趋势分组" }), { target: { value: "month" } });
    await waitFor(() => expect(api.load).toHaveBeenLastCalledWith("501", expect.objectContaining({ grain: "month" }), expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("link", { name: "经营数据核对" }));
    expect(screen.getByRole("status")).toHaveTextContent("cycle=quarter&comparison=year_over_year&sku_ids=11");
  });
  it("retains the historical catalog record on a direct return link", async () => {
    show("/products/501?from=2026-11-23&to=2026-11-29&fact_basis=catalog_snapshot&catalog_version=108&metric=sales");
    await screen.findByRole("heading", { name: "标准轻量夹克", level: 1 });
    expect(api.load).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("link", { name: "经营数据核对" }));
    expect(screen.getByRole("status")).toHaveTextContent("fact_basis=catalog_snapshot&catalog_version=108");
  });
});
