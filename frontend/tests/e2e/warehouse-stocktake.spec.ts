import { expect, test, type Page } from "@playwright/test";
import { demoOrder } from "../../src/features/production/OperationsExperience.fixtures";

const skus = Array.from({ length: 30 }, (_, index) => ({
  sku_id: String(1001 + index), style_id: String(200 + Math.floor(index / 6)),
  style_code: `DEMO-${1200 + Math.floor(index / 6)}`,
  standard_color: index % 2 ? "White" : "Black", standard_size: ["S", "M", "L"][index % 3],
  label: `DEMO-${1200 + Math.floor(index / 6)} · ${index % 2 ? "White" : "Black"} / ${["S", "M", "L"][index % 3]}`,
  code: `SIM-${1001 + index}`, status: "active", catalog_version: "STOCKTAKE-FICTIONAL",
}));
type CountLine = { sku_id: string; quality: string; units: string; purpose: string; counted_on?: string; evidence?: string };
type CountDocument = { id: string; revision: string; status: string; kind: string; warehouse_id: string; owner_id: string; business_date: string; reason: string; lines: CountLine[] };

async function install(page: Page, role = "data_manager") {
  const scope = { warehouse_id: "1", owner_id: "1", warehouse_name: "虚构成品仓", owner_name: "虚构货主", warehouse_type: "OWN", warehouse_status: "ACTIVE" };
  const warehouse = { id: "1", name: scope.warehouse_name, type: "OWN", status: "ACTIVE", revision: "1", country: "中国", inventory_state: "READY", scopes: [scope] };
  const balances = skus.map(sku => ({ ...sku, ...scope, sku_label: sku.label, state: "ready", on_hand_units: "30", qualified_units: "30", pending_units: "0", defective_units: "0", unassessed_units: "0", free_available_units: "25", reserved_units: "5", held_units: "0", revision: "1" }));
  const writes: { path: string; body: Record<string, unknown> }[] = [], unexpected: string[] = [], errors: string[] = [];
  let document: CountDocument | undefined;
  page.on("pageerror", error => errors.push(error.message));
  await page.context().addCookies([{ name: "clsen_csrf", value: "fictional-stocktake", url: "http://127.0.0.1" }]);
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    const json = (value: unknown) => route.fulfill({ json: value });
    if (path === "/api/production/inventory/availability-batch" && request.method() === "POST") {
      const body = request.postDataJSON() as { items: { sku_id: string }[] };
      return json({ items: body.items.map(item => ({ ...balances.find(balance => balance.sku_id === item.sku_id)!, dispatch_allowed_units: "25", own_reserved_units: "0" })) });
    }
    if (request.method() !== "GET") {
      const body = request.postDataJSON() as Record<string, unknown>;
      writes.push({ path, body });
      if (path === "/api/production/inventory/documents" && request.method() === "POST") {
        document = { ...body, id: "701", revision: "1", status: "DRAFT" } as CountDocument;
        return json(document);
      }
      if (document && path === "/api/production/inventory/documents/701/preview") {
        return json({ id: "701", revision: document.revision, preview_hash: "fictional-count-preview", impacts: document.lines.map(line => ({ warehouse_id: "1", sku_id: line.sku_id, on_hand_before: "30", on_hand_after: line.units, free_before: "25", free_after: String(Math.max(0, Number(line.units) - 5)) })) });
      }
      if (document && path === "/api/production/inventory/documents/701/confirm" && document.status === "DRAFT") {
        expect(body).toMatchObject({ expected_revision: "1", preview_hash: "fictional-count-preview" });
        document = { ...document, revision: "2", status: "POSTED" };
        for (const line of document.lines) {
          const balance = balances.find(item => item.sku_id === line.sku_id)!;
          balance.qualified_units = line.units; balance.on_hand_units = line.units;
          balance.free_available_units = String(Math.max(0, Number(line.units) - 5)); balance.revision = "2";
        }
        return json(document);
      }
    } else {
      if (path === "/api/stores") return json({ configured: false, items: [] });
      if (path === "/api/auth/me") return json({ id: 88, username: "fictional.stocktake", display_name: "虚构盘点测试", roles: [role] });
      if (path === "/api/data-calendar/site-context") return json({ site_id: 1, site_code: "US", display_name: "虚构站点", site_config_version_id: 2, source_timezone: "Asia/Shanghai", reporting_timezone: "Asia/Shanghai", currency_code: "USD" });
      if (path === "/api/catalog/production-sources/capabilities") return json({ scopes: [] });
      if (path === "/api/production/workbench") return json({ version: 1, directory_supported: true });
      if (path === "/api/production/warehouses") return json({ items: [warehouse], total: 1, page: 1, page_size: 50 });
      if (path === "/api/production/warehouses/1") return json(warehouse);
      if (path === "/api/production/skus") return json({ items: skus });
      if (path === "/api/production/orders") return json({ items: [demoOrder], total: 1, page: 1, page_size: 20 });
      if (path === "/api/production/orders/101") return json(demoOrder);
      if (path === "/api/production/inventory/availability") return json({ items: balances, scopes: [scope], writes_enabled: true, opening_enabled: false, production_receipts_supported: true });
      if (path === "/api/production/inventory/documents") return json({ items: document ? [document] : [], total: document ? 1 : 0, limit: 200 });
      if (path === "/api/production/inventory/documents/701" && document) return json(document);
      if (path === "/api/production/inventory/loans") return json({ items: [{ id: "71", document_id: "81", warehouse_id: "1", owner_id: "1", sku_id: "1001", borrower: "虚构借用人", outstanding_units: "7", borrowed_units: "7", returned_units: "0", settled_units: "0", revision: "1", is_active: true }] });
      if (["/api/production/inventory/plans", "/api/production/inventory/destination-receipts"].includes(path)) return json({ items: [] });
      if (path === "/api/production/shipments") return json({ items: [], total: 0, page: 1, page_size: 20 });
    }
    unexpected.push(`${request.method()} ${path}`);
    return route.fulfill({ status: 422, json: { error: { code: "fictional_fixture_missing", message: "未配置此虚构测试响应" } } });
  });
  return { writes, unexpected, errors, balances, document: () => document };
}

async function openFromStock(page: Page) {
  await page.goto("/production/warehouses/1?owner=1&tab=stock");
  await page.getByRole("button", { name: /DEMO-1200 Black S 库存明细 SKU 1001/ }).click();
  await page.getByRole("link", { name: "盘点此规格", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "登记盘点", exact: true });
  await expect(dialog.getByRole("combobox", { name: "盘点商品1", exact: true })).toContainText(skus[0]!.label);
  return dialog;
}

for (const width of [1070, 768, 390]) {
  test(`stocktake selects a second SKU and confirms from the stock cell at ${width}px`, async ({ page, browser }, testInfo) => {
    const touchContext = width === 390 ? await browser.newContext({ viewport: { width, height: 843 }, hasTouch: true }) : undefined;
    if (touchContext) page = await touchContext.newPage();
    try {
      await page.setViewportSize({ width, height: 843 });
      const fixture = await install(page), dialog = await openFromStock(page);
      await dialog.getByRole("button", { name: "增加商品", exact: true }).click();
      const trigger = dialog.getByRole("combobox", { name: "盘点商品2", exact: true });
      await trigger.click();
      const search = page.getByRole("searchbox", { name: "搜索盘点商品2", exact: true });
      await search.fill("DEMO-1200 White M");
      const option = page.getByRole("option", { name: skus[1]!.label, exact: true });
      if (touchContext) await option.tap(); else await option.click({ timeout: 3000 });
      await expect(trigger).toContainText(skus[1]!.label);
      await expect(dialog.getByRole("combobox", { name: "盘点商品1", exact: true })).toContainText(skus[0]!.label);
      expect(fixture.writes).toEqual([]);
      await dialog.getByLabel("盘点商品1状态", { exact: true }).selectOption("QUALIFIED");
      await dialog.getByLabel("盘点商品2状态", { exact: true }).selectOption("QUALIFIED");
      await dialog.getByLabel("盘点商品1实盘总数", { exact: true }).fill("0");
      await dialog.getByLabel("盘点商品2实盘总数", { exact: true }).fill("32");
      await page.screenshot({ path: testInfo.outputPath(`stocktake-${width}-filled.png`) });
      await dialog.getByRole("button", { name: "下一步", exact: true }).click();
      await expect(dialog.getByRole("list", { name: "登记步骤" })).toContainText("日期与依据");
      await dialog.getByLabel(/^来源依据/).fill("虚构测试盘点，不代表真实业务");
      await dialog.getByLabel(/^盘点证据1/).fill("虚构清点记录A");
      await dialog.getByLabel(/^盘点证据2/).fill("虚构清点记录B");
      await dialog.getByRole("button", { name: "保存草稿并核对", exact: true }).click();
      await expect(dialog.getByRole("table", { name: "确认后的库存变化", exact: true })).toBeVisible();
      expect(fixture.document()?.lines).toEqual(expect.arrayContaining([expect.objectContaining({ sku_id: "1001", units: "0", purpose: "COUNT" }), expect.objectContaining({ sku_id: "1002", units: "32", purpose: "COUNT" })]));
      expect(fixture.balances[0]!.on_hand_units).toBe("30");
      expect(fixture.document()?.status).toBe("DRAFT");
      await dialog.getByRole("button", { name: "确认本次盘点", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole("heading", { name: "虚构成品仓", exact: true })).toBeVisible();
      expect(fixture.document()?.status).toBe("POSTED");
      expect(fixture.balances.slice(0, 2).map(item => item.on_hand_units)).toEqual(["0", "32"]);
      expect(fixture.writes.filter(write => write.path.endsWith("/confirm"))).toHaveLength(1);
      expect(fixture.errors).toEqual([]); expect(fixture.unexpected).toEqual([]);
    } finally { await touchContext?.close(); }
  });
}

test("stocktake search, keyboard, resizing and cancel preserve scope without writes", async ({ page }) => {
  const fixture = await install(page), dialog = await openFromStock(page);
  await dialog.getByRole("button", { name: "增加商品", exact: true }).click();
  const trigger = dialog.getByRole("combobox", { name: "盘点商品2", exact: true });
  await trigger.click();
  const search = page.getByRole("searchbox", { name: "搜索盘点商品2", exact: true });
  await search.fill("无匹配虚构商品");
  await expect(page.getByRole("status").filter({ hasText: "无匹配结果" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible(); await expect(trigger).toBeFocused();
  await trigger.click(); await page.getByRole("searchbox", { name: "搜索盘点商品2", exact: true }).fill("DEMO-1204");
  await page.setViewportSize({ width: 390, height: 843 });
  await page.getByRole("option", { name: skus[25]!.label, exact: true }).click();
  await expect(trigger).toContainText(skus[25]!.label);
  await page.setViewportSize({ width: 1070, height: 843 });
  const otherFormat = dialog.getByRole("link", { name: "整理其他格式表格", exact: true });
  await expect(otherFormat).toHaveAttribute("href", "/production/stock/intake?method=table&layout=raw");
  await otherFormat.click();
  const prompt = page.getByRole("dialog", { name: "还有未保存的内容", exact: true });
  await expect(prompt).toBeVisible();
  await prompt.getByRole("button", { name: "继续填写", exact: true }).click();
  await expect(trigger).toContainText(skus[25]!.label);
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await page.getByRole("button", { name: "放弃并离开", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(fixture.writes).toEqual([]); expect(fixture.unexpected).toEqual([]);
});

for (const operation of [
  { view: "count", title: "登记盘点", field: "盘点商品1" },
  { view: "loan", title: "登记借出", field: "商品颜色与尺码" },
  { view: "quality", title: "登记质量变化", field: "商品颜色与尺码" },
]) {
  test(`${operation.title} selects from its real shared dialog without a prefilled SKU`, async ({ page }) => {
    const fixture = await install(page);
    await page.goto(`/production/warehouses/1?owner=1&tab=adjust&adjust_view=${operation.view}&operation=new&editor=1`);
    const dialog = page.getByRole("dialog", { name: operation.title, exact: true });
    await dialog.getByRole("combobox", { name: operation.field, exact: true }).click();
    await page.getByRole("option", { name: skus[1]!.label, exact: true }).click();
    await expect(dialog.getByRole("combobox", { name: operation.field, exact: true })).toContainText(skus[1]!.label);
    expect(fixture.writes).toEqual([]); expect(fixture.unexpected).toEqual([]);
  });
}

test("return retains the linked loan SKU and readonly stock offers no editing", async ({ page }) => {
  const fixture = await install(page);
  await page.goto("/production/warehouses/1?owner=1&tab=adjust&adjust_view=loan&operation=new&editor=1&sku_id=1001&loan_id=71");
  const dialog = page.getByRole("dialog", { name: "登记归还", exact: true });
  await expect(dialog.getByRole("combobox", { name: "商品颜色与尺码", exact: true })).toBeDisabled();
  await expect(dialog).toContainText("虚构借用人");
  expect(fixture.writes).toEqual([]); expect(fixture.unexpected).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
  const readonly = await install(page, "viewer");
  await page.goto("/production/warehouses/1?owner=1&tab=stock");
  await page.getByRole("button", { name: /DEMO-1200 Black S 库存明细 SKU 1001/ }).click();
  await expect(page.getByRole("link", { name: "盘点此规格", exact: true })).toHaveCount(0);
  expect(readonly.writes).toEqual([]); expect(readonly.unexpected).toEqual([]);
});

test("production receipt keeps the shared dialog body and footer usable", async ({ page }, testInfo) => {
  const fixture = await install(page);
  await page.goto("/production/warehouses/1?owner=1&tab=records&mode=receive&receive=1&source_order=101");
  const dialog = page.getByRole("dialog", { name: "入库", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "填入待入库数", exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("production-receipt-dialog.png") });
  expect(fixture.unexpected).toEqual([]);
});

test("production dispatch keeps a searchable SKU menu inside the shared dialog", async ({ page }, testInfo) => {
  const fixture = await install(page);
  await page.goto("/production/shipments/new?flow=guided&purpose=WAREHOUSE_DISPATCH&warehouse_id=1&owner_id=1");
  const dialog = page.getByRole("dialog", { name: "新建仓库出货", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox", { name: "本批实际发货目的地", exact: true }).fill("虚构目的仓，仅测试");
  await dialog.getByRole("button", { name: "下一步", exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath("production-dispatch-dialog.png") });
  const trigger = dialog.getByRole("combobox", { name: "出货SKU 1", exact: true });
  await trigger.click();
  await page.getByRole("searchbox", { name: "搜索出货SKU 1", exact: true }).fill(skus[1]!.code);
  await page.getByRole("option", { name: skus[1]!.code, exact: true }).click();
  await expect(trigger).toContainText(skus[1]!.code);
  await expect(dialog.getByRole("button", { name: "下一步", exact: true })).toBeVisible();
  expect(fixture.writes).toEqual([]);
  expect(fixture.unexpected).toEqual([]);
});
