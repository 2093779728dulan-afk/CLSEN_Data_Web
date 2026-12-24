import { expect, test } from "@playwright/test";
import { analysisFixture } from "../../src/features/products/ProductDetailAnalysisView.fixtures";
import type { AnalysisQuery } from "../../src/features/products/salesAnalysisApi";

test("detail restores URL semantics, safe source text, null gaps and responsive layout", async ({ page }) => {
  const unsafe = "<img src=x onerror=alert(1)>";
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/stores") return route.fulfill({ json: { configured: false, items: [] } });
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { id: 1, username: "viewer", display_name: "查看人员", roles: ["viewer"] } });
    if (url.pathname === "/api/data-calendar/site-context") return route.fulfill({ json: { site_id: 1, site_code: "US", display_name: "美国站", site_config_version_id: 2, source_timezone: "UTC", reporting_timezone: "UTC", currency_code: "USD" } });
    if (url.pathname.endsWith("/analysis-fields")) return route.fulfill({ json: { fields: [{ report_type: "business_report", key: "sku", source_header: "SKU", access: "readable", source_type: "text", unit: null }] } });
    if (url.pathname.endsWith("/analysis")) {
      const value = analysisFixture(Object.fromEntries(url.searchParams) as unknown as AnalysisQuery, "no-reports");
      return route.fulfill({ json: { ...value, observations: url.searchParams.has("include_source_fields") ? [{ report_type: "business_report", source_key_id: "1", version_id: "1", sku_id: "11", report_date: "2026-08-24", values: { sku: unsafe } }] : [] } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/products/501?from=2026-08-22&to=2026-08-24&grain=day&dimension=total&series=obsolete");
  await expect(page.getByRole("heading", { level: 1, name: "标准轻量夹克" })).toBeVisible();
  const trend = page.getByRole("region", { name: "期间销售趋势" });
  await expect(trend).toContainText("无报表");
  await expect(page).not.toHaveURL(/series=/);
  await page.getByRole("button", { name: "查看日报源字段", exact: true }).click();
  const source = page.getByRole("region", { name: "日报源字段", exact: true });
  await expect(source).toContainText(unsafe); await expect(source.locator("img")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "趋势分组", exact: true })).toHaveValue("day");
  await expect(trend).toContainText("无报表");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
