import { expect, test } from "@playwright/test";
import { analysisFixture } from "../../src/features/products/ProductDetailAnalysisView.fixtures";
import type { AnalysisQuery } from "../../src/features/products/salesAnalysisApi";

for (const width of [1280, 390]) test(`actual detail async metrics, URL, color recovery and back at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const state = { hold: false, fail: false, colorFail: false }; let release: (() => void) | undefined;
  const calls: URL[] = []; const unexpected: string[] = []; const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
    if (request.method() !== "GET") { unexpected.push(`${request.method()} ${path}`); return route.fulfill({ status: 405 }); }
    if (path === "/api/stores") return route.fulfill({ json: { configured: false, items: [] } });
    if (path === "/api/auth/me") return route.fulfill({ json: { id: 88, username: "demo-viewer", display_name: "示例查看人员", roles: ["viewer"] } });
    if (path === "/api/data-calendar/site-context") return route.fulfill({ json: { site_id: 1, site_code: "US", display_name: "示例美国站点", site_config_version_id: 2, source_timezone: "America/Los_Angeles", reporting_timezone: "America/Los_Angeles", currency_code: "USD" } });
    if (path === "/api/dashboard/styles/501/analysis") {
      calls.push(url);
      if (state.hold) await new Promise<void>(resolve => { release = resolve; });
      if (state.fail || state.colorFail && url.searchParams.get("dimension") === "color") return route.fulfill({ status: 503, json: { error: { code: "synthetic_failure", message: "示例读取失败" } } });
      if (url.searchParams.get("series") === "unknown-series") return route.fulfill({ status: 422, json: { error: { code: "analytics_series_invalid", message: "示例系列已失效" } } });
      const data = analysisFixture(Object.fromEntries(url.searchParams) as unknown as AnalysisQuery, "read-only");
      return route.fulfill({ json: data });
    }
    unexpected.push(`${request.method()} ${path}`); return route.fulfill({ status: 500, json: {} });
  });
  await page.goto("/products/501?from=2026-08-22&to=2026-08-24");
  const heading = page.getByRole("heading", { name: "标准轻量夹克", exact: true }); await expect(heading).toBeVisible();
  const trend = page.getByRole("region", { name: "期间销售趋势", exact: true });
  await expect(trend.getByRole("row")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "核对待归属来源", exact: true })).toHaveCount(0);
  const pending = page.getByRole("region", { name: "正在读取经营数据", exact: true });
  state.hold = true;
  await page.getByRole("combobox", { name: "拆分维度", exact: true }).selectOption("sku");
  await expect(page).toHaveURL(/dimension=sku/);
  await expect(pending).toBeVisible();
  await expect(trend).toHaveCount(0);
  state.hold = false; release?.();
  await expect(trend.getByRole("row")).toHaveCount(3);
  await page.getByRole("combobox", { name: "分析范围", exact: true }).selectOption("11");
  await expect(page).toHaveURL(/sku_id=11/);
  await page.getByRole("combobox", { name: "退货口径", exact: true }).selectOption("report_date");
  await expect(page.getByRole("combobox", { name: "退货口径", exact: true })).toHaveValue("report_date");
  await page.getByRole("combobox", { name: "趋势分组", exact: true }).selectOption("month");
  await page.reload(); await expect(heading).toBeVisible();
  await expect(page.getByRole("combobox", { name: "分析范围", exact: true })).toHaveValue("11");
  await expect(page.getByRole("combobox", { name: "趋势分组", exact: true })).toHaveValue("month");
  state.fail = true;
  await page.getByRole("button", { name: "刷新经营数据", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("经营数据读取失败");
  await expect(heading).toHaveCount(0);
  state.fail = false;
  await page.getByRole("button", { name: "按原条件重试", exact: true }).click();
  await expect(heading).toBeVisible();
  expect(calls.some(url => url.searchParams.get("sku_id") === "11" && url.searchParams.get("return_basis") === "report_date")).toBe(true);
  await expect(page.getByRole("link", { name: "查看退货日报", exact: true })).toHaveAttribute("href", /sku_ids=11/);
  expect(unexpected).toEqual([]); expect(errors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
