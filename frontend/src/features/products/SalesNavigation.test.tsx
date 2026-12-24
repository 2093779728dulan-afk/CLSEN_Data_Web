import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { WorkspaceShell } from "../../app/WorkspaceShell";
import { SalesCenterNavigation } from "./SalesCenterNavigation";
import { salesNavigation } from "./salesNavigation";

function Workspace() {
  const location = useLocation();
  return <WorkspaceShell analyticsSource="p0_catalog" principal={{ id: 1, username: "nav.viewer", display_name: "导航测试", roles: ["viewer"] }} siteContext={{ site_id: 1, site_code: "US", display_name: "Amazon US", site_config_version_id: 1, source_timezone: "UTC", reporting_timezone: "America/Los_Angeles", currency_code: "USD" }} today="2026-12-07" online logoutBusy={false} onLogout={() => {}}>
    <SalesCenterNavigation dailyUrl="/products/daily?from=2026-09-01&to=2026-09-30&sku_ids=100" />
    <output aria-label="当前导航地址">{location.pathname}{location.search}</output>
  </WorkspaceShell>;
}
function show(path: string, state?: unknown) { return render(<MemoryRouter initialEntries={[{ pathname: path.split("?")[0], search: path.includes("?") ? `?${path.split("?")[1]}` : "", state }]}><Workspace /></MemoryRouter>); }

describe("analysis and AI access navigation ownership", () => {
  it.each(["/products", "/products/reports?cycle=month", "/products/daily?sku_ids=100", "/products/availability"])("keeps only business tabs on %s", path => {
    show(path);
    const nav = screen.getByRole("navigation", { name: "经营数据核对导航" });
    expect(within(nav).getAllByRole("link").map(link => link.textContent)).toEqual(["经营总览", "数据明细", "实际供数范围", "多店汇总"]);
    expect(within(nav).queryByRole("link", { name: /接入|身份/ })).not.toBeInTheDocument();
    const main = screen.getByRole("navigation", { name: "工作区" });
    expect(within(main).getByRole("link", { name: "产品分析" })).toHaveAttribute("aria-current", "page");
    expect(within(main).getByRole("link", { name: "AI 接入" })).not.toHaveAttribute("aria-current");
  });
  it.each(["/ai-access", "/products/identities?style_id=23"])("belongs to AI access for both sidebar and local tabs on %s", path => {
    show(path);
    const nav = screen.getByRole("navigation", { name: "AI 接入导航" });
    expect(within(nav).getAllByRole("link").map(link => link.textContent)).toEqual(["MCP 接入与调用", "知识库身份核对"]);
    expect(screen.queryByRole("navigation", { name: "经营数据核对导航" })).not.toBeInTheDocument();
    const main = screen.getByRole("navigation", { name: "工作区" });
    expect(within(main).getByRole("link", { name: "AI 接入" })).toHaveAttribute("aria-current", "page");
    expect(within(main).getByRole("link", { name: "产品分析" })).not.toHaveAttribute("aria-current");
  });
  it.each(["/products/reports?cycle=month&anchor_date=2026-09-15&style_ids=23&comparison=year_over_year", "/products/daily?from=2026-09-01&to=2026-09-30&sku_ids=100&report_type=return_report"])("retains the exact business selection through sidebar, identity tab and back for %s", path => {
    const reportUrl = "/products/reports?cycle=month&anchor_date=2026-09-15&style_ids=23";
    show(path, { reportUrl });
    fireEvent.click(within(screen.getByRole("navigation", { name: "工作区" })).getByRole("link", { name: "AI 接入" }));
    fireEvent.click(within(screen.getByRole("navigation", { name: "AI 接入导航" })).getByRole("link", { name: "知识库身份核对" }));
    const back = within(screen.getByRole("navigation", { name: "工作区" })).getByRole("link", { name: "产品分析" });
    expect(back).toHaveAttribute("href", path); fireEvent.click(back);
    expect(screen.getByLabelText("当前导航地址")).toHaveTextContent(path);
  });
  it("keeps legacy daily bookmarks and rejects unrelated return targets", () => {
    const query = "?from=2026-09-01&to=2026-09-30&sku_ids=100";
    expect(salesNavigation({ pathname: "/products", search: query, state: null }).context.dailyUrl).toBe(`/products/daily${query}`);
    const navigation = salesNavigation({ pathname: "/ai-access", search: "", state: { reportUrl: "https://example.invalid", dailyUrl: "//example.invalid", analysisReturnUrl: "/products/identities?style_id=23" } });
    expect(navigation.context).toEqual({ reportUrl: "/products/reports", dailyUrl: "/products/daily", analysisReturnUrl: "/products" });
  });
});
