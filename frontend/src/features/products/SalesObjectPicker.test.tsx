import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SalesObjectPicker } from "./SalesObjectPicker";
import { SalesQuantityChart } from "./SalesQuantityChart";

const api = vi.hoisted(() => ({ styles: vi.fn(), skus: vi.fn(), chart: vi.fn() }));
vi.mock("../../app/AuthzGenerationContext", () => ({ useAuthzGeneration: () => ({ generation: 1 }) }));
vi.mock("./productAnalyticsApi", async original => ({ ...await original<typeof import("./productAnalyticsApi")>(), loadStyleChoices: api.styles, loadSkuChoices: api.skus }));
vi.mock("react-apexcharts", () => ({ default: (props: unknown) => { api.chart(props); return null; } }));
beforeEach(() => {
  api.chart.mockClear();
  api.styles.mockResolvedValue({ catalog_version_id: "1", rows: [{ style_id: "10", style_code: "SIM-54", standard_name: "Synthetic", status: "enabled" }], page: 1, page_size: 50, total_rows: 1 });
  api.skus.mockResolvedValue({ catalog_version_id: "1", style: { style_id: "10", style_code: "SIM-54", standard_name: "Synthetic" }, variants: Array.from({ length: 54 }, (_, i) => ({ sku_id: String(i + 1), standard_color: "Ivory", standard_size: `S${i}`, status: "enabled" })) });
});

it("selects all SKU of a style without enumerating or truncating its 54 identities", async () => {
  const apply = vi.fn();
  render(<SalesObjectPicker query={{}} onApply={apply} onClose={() => undefined} scopeId="1" catalogVersion="1" cache={{ scope: "SIM", styles: new Map(), skus: new Map() }} />);
  fireEvent.click(screen.getByRole("button", { name: "整款全部SKU" }));
  const item = await screen.findByRole("radio", { name: /SIM-54/ });
  fireEvent.click(item);
  fireEvent.click(screen.getByRole("button", { name: "应用选择" }));
  expect(apply).toHaveBeenCalledWith({ style_ids: ["10"], sku_ids: undefined, dimension: "sku", include_inactive: false });
});

it("keeps the explicit SKU limit and offers whole style selection instead of truncating", async () => {
  const apply = vi.fn();
  render(<SalesObjectPicker query={{ sku_ids: Array.from({ length: 50 }, (_, i) => String(i + 1)), dimension: "sku" }} onApply={apply} onClose={() => undefined} scopeId="1" catalogVersion="1" cache={{ scope: "SIM", styles: new Map(), skus: new Map() }} />);
  fireEvent.change(await screen.findByLabelText("添加指定SKU的款式"), { target: { value: "10" } });
  fireEvent.change(await screen.findByLabelText("查找SKU"), { target: { value: "S53" } });
  expect(await screen.findByRole("checkbox", { name: "SIM-54 · Ivory · S53" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "查看整款全部SKU" }));
  fireEvent.click(screen.getByRole("button", { name: "应用选择" }));
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ style_ids: ["10"], sku_ids: undefined, dimension: "sku" }));
});

it("keeps multi-series legends in normal document flow without Apex runtime legend styling", async () => {
  render(<SalesQuantityChart metric="units" labels={["2026-09-01"]} series={[{ key: "1", name: "Ivory M", data: [0], partial: [false] }, { key: "2", name: "Ivory L", data: [null], partial: [true] }]} />);
  const legend = screen.getByRole("list", { name: "经营周期趋势 · 销量图例" });
  expect(within(legend).getAllByRole("listitem")).toHaveLength(2);
  await waitFor(() => expect(api.chart).toHaveBeenCalled());
  expect(api.chart.mock.calls[0]![0]).toMatchObject({ options: { legend: { show: false } } });
  expect(screen.getByText(/未知/)).toBeInTheDocument();
});

it("filters grouped SKU candidates without applying or dropping an earlier selection", async () => {
  api.skus.mockResolvedValue({ catalog_version_id: "1", style: { style_id: "10", style_code: "SIM-54", standard_name: "Synthetic" }, variants: [
    { sku_id: "1", standard_color: "Ivory", standard_size: "M", status: "enabled" },
    { sku_id: "2", standard_color: "Ivory", standard_size: "L", status: "enabled" },
    { sku_id: "3", standard_color: "Black", standard_size: "M", status: "enabled" },
    { sku_id: "4", standard_color: "Black", standard_size: "L", status: "enabled" },
  ] });
  const apply = vi.fn();
  render(<SalesObjectPicker query={{ sku_ids: ["1"], dimension: "sku" }} onApply={apply} onClose={() => undefined} scopeId="1" catalogVersion="1" cache={{ scope: "SIM", styles: new Map(), skus: new Map() }} />);
  fireEvent.change(await screen.findByLabelText("添加指定SKU的款式"), { target: { value: "10" } });
  fireEvent.change(await screen.findByLabelText("颜色"), { target: { value: "Black" } });
  fireEvent.change(screen.getByLabelText("尺码"), { target: { value: "M" } });
  expect(screen.queryByRole("checkbox", { name: "SIM-54 · Black · L" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "SIM-54 · Black · M" }));
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "应用选择" }));
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ sku_ids: ["1", "3"], style_ids: undefined }));
});

it("bounds the rendered SKU page and preserves selection across pages and search", async () => {
  api.skus.mockResolvedValue({ catalog_version_id: "1", style: { style_id: "10", style_code: "SIM-200", standard_name: "Synthetic" }, variants: Array.from({ length: 200 }, (_, i) => ({ sku_id: String(i + 1), standard_color: "Ivory", standard_size: `S${i}`, status: "enabled" })) });
  const apply = vi.fn();
  render(<SalesObjectPicker query={{ dimension: "sku", sku_ids: ["1"] }} onApply={apply} onClose={() => undefined} scopeId="1" catalogVersion="1" cache={{ scope: "SIM", styles: new Map(), skus: new Map() }} />);
  fireEvent.change(await screen.findByLabelText("添加指定SKU的款式"), { target: { value: "10" } });
  await screen.findByLabelText("查找SKU");
  expect(screen.getAllByRole("checkbox").filter(item => item.getAttribute("aria-label")?.startsWith("SIM-200") || item.closest("label")?.textContent?.includes("SIM-200"))).toHaveLength(20);
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "SIM-200 · Ivory · S20" }));
  fireEvent.change(screen.getByLabelText("查找SKU"), { target: { value: "S199" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "SIM-200 · Ivory · S199" }));
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "应用选择" }));
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ sku_ids: ["1", "21", "200"] }));
});
