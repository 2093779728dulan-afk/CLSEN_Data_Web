import { expect, test } from "@playwright/test";
import { analysisFixture } from "../../src/features/products/ProductDetailAnalysisView.fixtures";
import { ledgerFixture } from "../../src/features/products/ProductLedgerView.fixtures";
import type { AnalysisQuery } from "../../src/features/products/salesAnalysisApi";

test("quantity reconciliation completes weekly preview, breakdown, sources and recovery on mobile", async ({ page }, testInfo) => {
  const requests: URL[] = [];
  let failOnce = true;
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { id: 1, username: "synthetic-viewer", display_name: "合成查看员", roles: ["viewer"] } });
    if (url.pathname === "/api/data-calendar/site-context") return route.fulfill({ json: { site_id: 1, site_code: "US", display_name: "美国站", site_config_version_id: 1, source_timezone: "UTC", reporting_timezone: "UTC", currency_code: "USD" } });
    if (url.pathname === "/api/catalog/categories") return route.fulfill({ json: { categories: [] } });
    if (url.pathname.endsWith("/style-ledger")) return route.fulfill({ json: ledgerFixture("partial") });
    if (url.pathname.endsWith("/analysis-fields")) return route.fulfill({ json: { fields: [{ report_type: "business_report", key: "sku", source_header: "SKU", access: "readable", source_type: "text", unit: null }] } });
    if (url.pathname.endsWith("/analysis") || url.pathname.endsWith("/analysis-preview")) {
      requests.push(url);
      const query = Object.fromEntries(url.searchParams) as unknown as AnalysisQuery;
      if (url.pathname.endsWith("/analysis-preview")) {
        expect(url.searchParams.get("expected_snapshot")).toBe("1".repeat(64));
        expect(url.searchParams.get("grain")).toBe("week");
        return route.fulfill({ json: { representation: "quantity-v1", result_view: url.searchParams.get("result_view"), snapshot: "1".repeat(64), summary: { values: { units: 12, returns: 14 }, return_reasons: [{ code: "APPAREL_TOO_SMALL", quantity: 5 }, { code: "APPAREL_COLOR", quantity: 7 }, { code: null, quantity: 2 }] }, coverage: { business_report: { published_days: 6, expected_days: 7, missing_dates: ["2026-11-29"] } } } });
      }
      if (failOnce) { return route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "Synthetic failure" } } }); }
      if (query.grain === "day") return route.fulfill({ status: 422, json: { error: { code: "analytics_response_too_large", message: "Synthetic size limit" } } });
      const value = analysisFixture(query, "partial");
      value.permissions.can_manage_catalog = false;
      const source = url.searchParams.get("include_source_fields") === "true";
      const second = url.searchParams.get("page") === "2";
      if (second) expect(url.searchParams.get("expected_snapshot")).toBe(value.snapshot);
      return route.fulfill({ json: { ...value, observations: source ? [{ report_type: "business_report", source_key_id: second ? "2" : "1", version_id: "1", sku_id: "11", report_date: "2026-11-23", values: { sku: "DEMO-RED-S" } }] : [], has_more: source && !second, next_page: source && !second ? 2 : null } });
    }
    return route.fulfill({ json: {} });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/products?from=2026-11-23&to=2026-11-29&search=10001");
  await expect(page.getByRole("heading", { name: "经营数据核对", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: /销售额|平均单价/ })).toHaveCount(0);
  await page.getByRole("button", { name: "查看款号 10001 商品信息" }).click();
  await page.getByRole("link", { name: "进入款式详情" }).click();
  await expect(page.getByRole("button", { name: "按原条件重试" })).toBeVisible();
  failOnce = false;
  await page.getByRole("button", { name: "按原条件重试" }).click();
  await expect(page.getByRole("heading", { name: "标准轻量夹克", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "趋势分组" })).toHaveValue("week");
  const trend = page.getByRole("region", { name: "期间销售趋势" });
  await expect(trend.getByRole("row")).toHaveCount(2);
  await expect(page.getByText(/经营 6\/7 天/)).toBeVisible();
  const reasons = page.getByRole("region", { name: "退货原因汇总" });
  await expect(reasons.getByRole("row")).toHaveCount(4);
  await expect(reasons.getByRole("row").filter({ hasText: "尺码偏小" }).getByRole("cell", { name: "5", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "预览 Agent 实际结果" }).click();
  const preview = page.getByRole("region", { name: "Agent 结果预览" });
  await expect(preview.locator("pre")).toContainText('"result_view": "summary"');
  const data = JSON.parse(await preview.locator("pre").innerText()) as Record<string, unknown>;
  expect(data).not.toHaveProperty("periods"); expect(data).not.toHaveProperty("variants");
  await expect(preview.locator("pre")).not.toContainText('"sales"');
  await page.getByRole("combobox", { name: "拆分维度" }).selectOption("sku");
  await expect(trend.getByRole("row")).toHaveCount(3);
  await page.getByRole("combobox", { name: "分析范围", exact: true }).selectOption("11");
  await expect.poll(() => requests.at(-1)?.searchParams.get("sku_id")).toBe("11");
  await page.getByRole("button", { name: "查看日报源字段" }).click();
  await page.getByRole("button", { name: "下一页源字段" }).click();
  await expect(page.getByText("第 2 页 · 当前查询已读至末页")).toBeVisible();
  await page.getByRole("button", { name: "返回第一页" }).click();
  await expect(page.getByText("第 1 页 · 还有后续记录")).toBeVisible();
  await page.getByRole("combobox", { name: "趋势分组" }).selectOption("day");
  await expect(page.getByText(/本次结果较大/)).toBeVisible();
  await expect(page.getByRole("button", { name: "按原条件重试" })).toHaveCount(0);
  await page.getByRole("combobox", { name: "趋势分组" }).selectOption("month");
  await expect(reasons).toBeVisible();
  await expect(page.getByRole("combobox", { name: "分析范围", exact: true })).toHaveValue("11");
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(trend).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("quantity-reconciliation-mobile.png"), fullPage: true });
  await page.reload();
  await expect(page.getByRole("combobox", { name: "分析范围", exact: true })).toHaveValue("11");
  await expect(page.getByRole("combobox", { name: "趋势分组" })).toHaveValue("month");
  await expect(page.getByRole("combobox", { name: "拆分维度" })).toHaveValue("sku");
  await page.getByRole("link", { name: "经营数据核对", exact: true }).click();
  await expect(page.getByPlaceholder("输入款号或标准名称")).toHaveValue("10001");
  await expect(page.getByRole("button", { name: "查看款号 10001 商品信息" })).toBeFocused();
  expect(requests.some(url => url.pathname.endsWith("/card"))).toBe(false);
});
