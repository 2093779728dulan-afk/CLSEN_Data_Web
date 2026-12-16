import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../../api/client";
import type { StyleLedgerResponse } from "./productAnalyticsTypes";

vi.mock("./SalesRecordsPanel", () => ({ SalesRecordsPanel: ({ query }: { query: unknown }) => <output aria-label="记录读取范围">{JSON.stringify(query)}</output> }));
vi.mock("../catalog/catalogApi", () => ({ listCatalogCategories: () => Promise.resolve([]) }));
vi.mock("../catalog/CatalogSetup", () => ({ CatalogSetup: () => <div>商品分析准备状态</div> }));
const loadStyleLedger = vi.fn();
vi.mock("./productAnalyticsApi", () => ({ loadStyleLedger: (...args: unknown[]): Promise<StyleLedgerResponse> => loadStyleLedger(...args) as Promise<StyleLedgerResponse> }));
vi.mock("../../app/AuthzGenerationContext", () => ({ useAuthzGeneration: () => ({ generation: 0 }) }));
import { ProductLedgerPage } from "./ProductLedgerPage";

function SearchHistory() {
  const location = useLocation();
  const navigate = useNavigate();
  return <><output aria-label="筛选地址">{location.search}</output>
    <button onClick={() => void navigate(-1)}>测试后退</button>
    <button onClick={() => void navigate(1)}>测试前进</button></>;
}

const metric = { denominator: null, expected_days: 31, is_partial: false, null_reason: null, numerator: null, observed_days: 31, source_completeness: "complete" as const, value: 2, value_state: "observed" as const };
const response = {
  coverage: { scope: "site", business: { confirmed_distinct_rows: 1, coverage_from: "2026-07-25", coverage_to: "2026-08-24", dedup_decision_rate: "1.000000", dedup_status: "complete", duplicate_of_rows: 0, eligible_rows: 1, excluded_rows: 0, expected_days: 31, identity_decision_rate: "1.000000", identity_status: "complete", mapped_rows: 1, mapping_rate: "1.000000", missing_days: 0, published_days: 31, report_coverage_rate: "1.000000", report_type: "business_report", unique_rows: 1, unmatched_rows: 0, unresolved_rows: 0 }, returns: {} },
  direction: "desc", page: 1, page_size: 50, permissions: {}, provenance: { catalog_version: 7, catalog_version_id: "107", consistent_as_of: "2026-08-24T10:00:00Z", fact_basis: "current", identity_source: "p0_catalog", identity_version_id: "107", reporting_timezone: "Asia/Shanghai" },
  reconciliation: { scope: "site", metric_status: {}, source_totals: {}, mapped_totals: {}, unmatched_totals: {}, excluded_totals: {}, duplicate_totals: {}, unresolved_duplicate_totals: {} },
  rows: [{ color_count: 2, latest_report_date: "2026-08-24", metrics: { units: metric, sales: { ...metric, value: "20.00" }, returns: metric, sessions: metric, conversion: { ...metric, value: "1.000000" } }, size_count: 3, sku_count: 4, source_title_count: 2, standard_name: "标准外套", status: "enabled", style_code: "ST-1", style_id: "101" }], sort: "units", total_rows: 1,
} as unknown as StyleLedgerResponse;
(response.coverage.returns as unknown) = { ...response.coverage.business, report_type: "return_report" };
for (const key of ["source_totals", "mapped_totals", "unmatched_totals", "excluded_totals", "duplicate_totals", "unresolved_duplicate_totals"] as const) (response.reconciliation[key] as unknown) = { conversion_denominator: 2, conversion_numerator: 2, returns: 2, sales: "20.00", sessions: 2, units: 2 };
(response.reconciliation.metric_status as unknown) = { conversion: "evaluable", returns: "evaluable", sales: "evaluable", sessions: "evaluable", units: "evaluable" };

describe("records workspace", () => {
  beforeEach(() => { loadStyleLedger.mockReset().mockResolvedValue(response); });
  function show(path = "/products/daily?from=2026-08-01&to=2026-08-24", state?: unknown) {
    return render(<MemoryRouter initialEntries={[{ pathname: path.split("?")[0], search: path.includes("?") ? "?" + path.split("?")[1] : "", state }]}><SearchHistory /><ProductLedgerPage today="2026-08-24" /></MemoryRouter>);
  }
  it("shows record scope without repeating quantity columns or rankings", async () => {
    show();
    expect(await screen.findByLabelText("记录读取范围")).toHaveTextContent('"from":"2026-08-01"');
    expect(screen.queryByRole("columnheader", { name: "销量（件）" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "退货关注" })).not.toBeInTheDocument();
    expect(screen.queryByText(/销售额|销售最高|转化率/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "数据明细" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "查找款式" }));
    expect(await screen.findByRole("table", { name: "稳定款式目录" })).toBeVisible();
  });
  it("retains SKU, dates, report type and originating comparison when changing basis", async () => {
    const reportUrl = "/products/reports?cycle=day&anchor_date=2026-08-22&comparison_dates=2026-08-21";
    show("/products/daily?from=2026-08-22&to=2026-08-22&sku_ids=11&sku_ids=12&return_basis=report_date&report_type=return_report", { reportUrl });
    await screen.findByLabelText("记录读取范围");
    fireEvent.change(screen.getByRole("combobox", { name: "退货日期" }), { target: { value: "event_date" } });
    await waitFor(() => expect(screen.getByLabelText("记录读取范围")).toHaveTextContent('"return_basis":"event_date"'));
    expect(screen.getByLabelText("记录读取范围")).toHaveTextContent('"sku_ids":["11","12"]');
    expect(loadStyleLedger.mock.lastCall?.[0]).toMatchObject({ style_ids: undefined, sku_ids: undefined });
    expect(screen.getByLabelText("记录读取范围")).toHaveTextContent('"report_type":"return_report"');
    expect(screen.getByRole("link", { name: "经营总览" })).toHaveAttribute("href", reportUrl);
  });
  it("keeps category and name search as a locator until a style is explicitly chosen", async () => {
    show("/products/daily?from=2026-08-01&to=2026-08-24&search=ST-1");
    expect(await screen.findByRole("dialog", { name: "查找款式" })).toBeVisible();
    expect(screen.queryByLabelText("记录读取范围")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "筛选此款" }));
    expect(await screen.findByLabelText("记录读取范围")).toHaveTextContent('"style_ids":["101"]');
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("preserves historical catalog identity in locator links and releases it for current facts", async () => {
    loadStyleLedger.mockResolvedValue({ ...response, provenance: { ...response.provenance, fact_basis: "catalog_snapshot" } });
    show("/products/daily?from=2026-08-01&to=2026-08-24&fact_basis=catalog_snapshot&catalog_version=107");
    await screen.findByLabelText("记录读取范围");
    fireEvent.click(screen.getByRole("button", { name: "查找款式" }));
    fireEvent.click(await screen.findByRole("button", { name: "查看款号 ST-1 商品信息" }));
    expect(screen.getByRole("link", { name: "查看日报记录" })).toHaveAttribute("href", expect.stringContaining("catalog_version=107"));
    fireEvent.click(screen.getByRole("button", { name: "关闭商品信息" }));
    fireEvent.keyDown(screen.getByRole("dialog", { name: "查找款式" }), { key: "Escape" });
    fireEvent.change(screen.getByRole("combobox", { name: "事实版本" }), { target: { value: "current" } });
    await waitFor(() => expect(loadStyleLedger.mock.lastCall?.[0]).toMatchObject({ fact_basis: "current", catalog_version: null }));
  });
  it("recovers from unmapped selection only by explicit clearing and preserves dates", async () => {
    loadStyleLedger.mockRejectedValueOnce(new ApiRequestError(409, "analytics_selected_identity_unmapped", "unmapped")).mockResolvedValue(response);
    show("/products/daily?from=2026-08-17&to=2026-08-23&sku_ids=11&return_basis=report_date");
    await screen.findByRole("heading", { name: "产品总表读取失败" });
    fireEvent.click(screen.getByRole("button", { name: "清除对象筛选" }));
    await screen.findByLabelText("记录读取范围");
    expect(loadStyleLedger.mock.lastCall?.[0]).toMatchObject({ sku_ids: undefined, from: "2026-08-17", to: "2026-08-23", return_basis: "report_date" });
  });
  it("retains back and forward dates without showing stale records", async () => {
    show(); await screen.findByLabelText("记录读取范围");
    fireEvent.change(screen.getByLabelText(/开始日期/), { target: { value: "2026-08-10" } });
    fireEvent.click(screen.getByRole("button", { name: "应用筛选" }));
    await waitFor(() => expect(screen.getByLabelText("记录读取范围")).toHaveTextContent('"from":"2026-08-10"'));
    fireEvent.click(screen.getByRole("button", { name: "测试后退" }));
    await waitFor(() => expect(screen.getByLabelText("记录读取范围")).toHaveTextContent('"from":"2026-08-01"'));
    fireEvent.click(screen.getByRole("button", { name: "测试前进" }));
    await waitFor(() => expect(screen.getByLabelText("记录读取范围")).toHaveTextContent('"from":"2026-08-10"'));
  });
  it("guides uninitialized scope without a futile retry", async () => {
    loadStyleLedger.mockRejectedValue(new ApiRequestError(409, "analytics_source_scope_required", "detail"));
    show();
    expect(await screen.findByRole("link", { name: "查看初始化与处理步骤" })).toHaveAttribute("href", "/catalog");
    expect(screen.queryByRole("button", { name: "按原条件重试" })).not.toBeInTheDocument();
  });
});
