import { expect, test } from "@playwright/test";

function report(cycle = "week") {
  const id = "2026-11-23:2026-11-28";
  const quality = { value_state: "observed", null_reason: null, is_partial: true, observed_days: 6, expected_days: 6, source_completeness: "partial" };
  const facts = { values: { units: 130, returns: 12 }, quality: { units: quality, returns: quality }, return_reasons: [{ code: "APPAREL_TOO_SMALL", label: "尺码偏小", label_status: "mapped", quantity: 12, share_of_observed_returns: "1.000000" }] };
  const rank = { metric: "units", direction: "desc", entries: [{ entity_id: "style:1", rank: 1 }], total_eligible: 1, excluded_count: 1, has_more: false, cutoff_tie_count: 0, includes_zero: true, population: "catalog_members_with_approved_mapping" };
  return { schema_version: "clsen-sales-report-v1", site_id: "1", site_code: "US", report_source_scope_id: "1", reporting_timezone: "UTC", as_of: "2026-11-28", snapshot: "a".repeat(64),
    query: { cycle, return_basis: "report_date", dimension: "style" }, current_period_id: id, baseline_period_id: null, trend_period_ids: [id], periods: [{ window: { period_id: id, label: cycle === "year" ? "2026" : cycle === "month" ? "2026-11" : cycle === "quarter" ? "2026-Q4" : "2026-W48", from_date: "2026-11-23", to_date: "2026-11-28", calendar_to_date: "2026-11-29", is_open: true, is_full_calendar_period: false }, facts, coverage: { business_report: { published_days: 6, expected_days: 6, missing_dates: [] }, return_report: { published_days: 6, expected_days: 6, missing_dates: [] } } }], comparison: null,
    entities: [{ entity_id: "style:1", style_id: "1", sku_id: null, style_code: "DEMO-001", label: "合成外套", standard_color: null, standard_size: null, status: "enabled", selected_sku_count: 1, mapped_sku_count: 1, periods: { [id]: facts }, comparison: null }],
    rankings: { highest_units: rank, lowest_units: { ...rank, direction: "asc" }, highest_returns: { ...rank, metric: "returns" } }, selected_entity_count: 2, site_quality: { scope: "site", unmatched_business_rows: 1, unmatched_return_rows: 0, unresolved_return_rows: 0 }, platform_identity_review: null,
    provenance: { catalog_version_id: "1", catalog_version: 1, return_dedup_snapshot_id: "1", site_config_version_id: "1", publication_members_digest: "a".repeat(64), publication_member_count: 12, published_member_count: 12, consistent_as_of: "2026-12-03T01:00:00Z", latest_business_report_date: "2026-11-28", latest_return_report_date: "2026-11-28", fact_basis: "current" }, warnings: [] };
}

test("quantity reports, real availability and explicit identities stay usable across viewports", async ({ page }) => {
  let revision = 0;
  const confirmation = { id: "1", sku_revision_id: "1", catalog_version_id: "1", revision: 1, state: "confirmed", knowledge_base_id: "synthetic-knowledge", parent_sku: "DEMO-001", seller_sku: "DEMO-001-N-M", knowledge_revision: "r1", knowledge_color: "Navy", knowledge_size: "Medium", observed_at: "2026-12-03T01:00:00Z", recorded_at: "2026-12-03T01:00:00Z", actor_user_id: "7", evidence: "两个合成来源显式身份一致" };
  await page.context().addCookies([{ name: "clsen_csrf", value: "synthetic-csrf", domain: "127.0.0.1", path: "/" }]);
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { id: 7, username: "synthetic-manager", display_name: "合成核对员", roles: ["data_manager"] } });
    if (url.pathname === "/api/data-calendar/site-context") return route.fulfill({ json: { site_id: 1, site_code: "US", display_name: "合成美国站", site_config_version_id: 1, reporting_timezone: "UTC", source_timezone: "UTC", currency_code: "USD" } });
    if (url.pathname === "/api/dashboard/sales-report") {
      if (url.searchParams.get("view") === "sources") return route.fulfill({ json: { snapshot: "a".repeat(64), items: [{ report_type: "business_report", report_date: "2026-11-28", published_version_id: "2" }], page: 1, page_size: 50, total_items: 1, has_more: false, next_page: null } });
      return route.fulfill({ json: report(url.searchParams.get("cycle") ?? "week") });
    }
    if (url.pathname === "/api/dashboard/style-ledger") return route.fulfill({ json: { rows: [{ style_id: "1", style_code: "DEMO-001", standard_name: "合成外套" }], page: 1, page_size: 50, total_rows: 1 } });
    if (url.pathname === "/api/dashboard/sales-availability") return route.fulfill({ json: { schema_version: "clsen-sales-availability-v1", site_id: "1", site_code: "US", report_source_scope_id: "1", source_scope_state: "confirmed", reporting_timezone: "UTC", queried_at: "2026-12-03T01:00:00Z", readiness: { prerequisites_present: false, catalog_approved: false, return_snapshot_present: false }, source_availability: { business_report: { first_published_date: "2026-11-23", latest_published_date: "2026-11-28", published_days_in_selection: 6 }, return_report: { first_published_date: "2026-11-23", latest_published_date: "2026-11-28", published_days_in_selection: 6 } }, from_date: "2026-11-23", to_date: "2026-11-29", snapshot: "b".repeat(64), days: [{ date: "2026-11-29", business_report: null, return_report: null }], page: 1, page_size: 60, total_days: 7, has_more: false, next_page: null } });
    if (url.pathname === "/api/dashboard/sales-identity-links") {
      if (route.request().method() === "POST") {
        expect(route.request().headers()["x-csrf-token"]).toBe("synthetic-csrf");
        const body = route.request().postDataJSON() as { expected_revision: number; independently_verified: boolean };
        expect(body.expected_revision).toBe(revision);
        expect(body.independently_verified).toBe(true); revision++;
        return route.fulfill({ json: { sku_id: "11", revision, state: "confirmed" } });
      }
      return route.fulfill({ json: { schema_version: "clsen-sales-identity-links-v1", site_id: "1", report_source_scope_id: "1", catalog_version_id: "1", snapshot: "c".repeat(64), can_confirm: true, items: [{ sku_id: "11", style_id: "1", standard_color: "Navy", standard_size: "M", internal_display_sku: "DEMO-001-N-M", state: revision ? "confirmed" : "unconfirmed", revision, knowledge_current_revision_verified: false, confirmation: revision ? confirmation : null }], page: 1, page_size: 50, total_items: 1, has_more: false, next_page: null, notes: [] } });
    }
    return route.fulfill({ json: {} });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/products/reports?anchor_date=2026-11-23&as_of=2026-11-28&return_basis=report_date");
  await expect(page.getByRole("heading", { name: /2026-W48 周报/ })).toBeVisible();
  await expect(page.getByRole("table", { name: "经营对象周期对比" })).toContainText("130 件");
  await expect(page.getByRole("table", { name: "经营对象周期对比" })).toContainText("尺码偏小 12");
  await page.getByRole("combobox", { name: "报告周期" }).selectOption("month");
  await page.getByRole("button", { name: "生成报告" }).click();
  await expect(page.getByRole("heading", { name: /2026-11 月报/ })).toBeVisible();
  await page.getByRole("button", { name: "选择对比对象" }).click();
  await page.getByRole("checkbox", { name: "DEMO-001 · 合成外套" }).click();
  await expect(page.getByRole("checkbox", { name: "DEMO-001 · 合成外套" })).toBeChecked();
  await expect(page).toHaveURL(/style_ids=1/);
  await page.getByRole("button", { name: "查看 Agent 报告" }).click();
  await expect(page.locator("pre")).toContainText('"units": 130');
  await expect(page.locator("pre")).not.toContainText('"sales"');
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.getByRole("button", { name: "核对发布来源" }).click();
  await expect(page.getByText("2026-11-28 · 销售 · 版本2")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.getByRole("link", { name: "实际供数范围", exact: true }).click();
  await expect(page.getByText("缺报（不是0）")).toHaveCount(2);
  await expect(page.getByText(/已批准目录：无/)).toBeVisible();
  await page.getByRole("link", { name: "知识库身份核对", exact: true }).click();
  await page.getByRole("combobox", { name: "核对款式" }).selectOption("1");
  await page.getByRole("button", { name: "核对对应", exact: true }).click();
  await expect(page.getByRole("table", { name: "跨系统SKU身份" })).toContainText("尚未确认");
  await page.getByRole("button", { name: "核对 Navy M" }).click();
  for (const [label, text] of [["知识库范围", "synthetic-knowledge"], ["知识库款式 parent_sku", "DEMO-001"], ["知识库 SKU seller_sku", "DEMO-001-N-M"], ["实际查询的知识库版本", "r1"], ["知识库颜色", "Navy"], ["知识库尺码", "Medium"], ["确认依据或撤销原因", "两个合成来源显式身份一致"]]) await page.getByRole("form", { name: "确认身份依据" }).getByLabel(label!, { exact: true }).fill(text!);
  await page.getByRole("checkbox", { name: /我已独立核对/ }).check();
  await page.getByRole("button", { name: "保存核对依据" }).click();
  await expect(page.getByRole("table", { name: "跨系统SKU身份" })).toContainText("已留存确认依据");
  await page.reload();
  await expect(page.getByRole("table", { name: "跨系统SKU身份" })).toContainText("r1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
