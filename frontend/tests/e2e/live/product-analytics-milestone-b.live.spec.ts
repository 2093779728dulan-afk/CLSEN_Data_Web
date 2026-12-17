import { expect, test } from "./catalogLiveFixtures";

type CurrentCatalog = { catalog: null | { skus: unknown[]; styles: Array<{ standard_name: string; style_code: string; style_id: string | number }> } };

test("Milestone B verifies real legacy and P0 product analytics without route mocks", async ({ viewerPage, viewerRequest }) => {
  test.setTimeout(90_000);
  const catalogResponse=await viewerRequest.get("/api/catalog/styles"); expect(catalogResponse.status()).toBe(200);
  const catalog=await catalogResponse.json() as CurrentCatalog; const style=catalog.catalog?.styles[0]; expect(style).toBeTruthy();
  expect(catalog.catalog?.skus).toHaveLength(10);
  const range={from:"2025-07-17",to:"2025-07-17"};
  const legacyLedger=await viewerRequest.get("/api/dashboard/product-ledger",{params:range}); expect(legacyLedger.status()).toBe(200); expect(legacyLedger.headers()["x-identity-source"]).toBe("legacy_parser"); expect(legacyLedger.headers()["x-identity-version"]).toBe("seller_sku_parser_v1");
  const p0Ledger=await viewerRequest.get("/api/dashboard/style-ledger",{params:range}); expect(p0Ledger.status(),await p0Ledger.text()).toBe(200); expect(p0Ledger.headers()["x-identity-source"]).toBe("p0_catalog"); const ledger=await p0Ledger.json() as {rows:Array<{style_id:string;standard_name:string}>}; expect(ledger.rows.some(row=>row.style_id===String(style?.style_id))).toBe(true);
  const legacyMissing=await viewerRequest.get("/api/dashboard/product-card/23010000",{params:range}); expect(legacyMissing.status()).toBe(404);
  const p0Missing=await viewerRequest.get("/api/dashboard/styles/23010000/card",{params:range}); expect(p0Missing.status()).toBe(404); expect(p0Missing.headers()["x-identity-source"]).toBeUndefined();
  const p0Card = await viewerRequest.get(`/api/dashboard/styles/${style!.style_id}/card`, { params: range });
  expect(p0Card.status()).toBe(200);
  expect(p0Card.headers()["x-identity-source"]).toBe("p0_catalog");
  const p0Requests:string[]=[]; viewerPage.on("request",request=>{const path=new URL(request.url()).pathname;if(path.startsWith("/api/dashboard/"))p0Requests.push(path);});
  await viewerPage.goto(`/products?from=${range.from}&to=${range.to}`);
  await expect(viewerPage.getByRole("heading", { level: 1, name: "经营数据核对", exact: true })).toBeVisible();
  await viewerPage.getByRole("button", { name: "查找款式", exact: true }).click();
  const locator = viewerPage.getByRole("dialog", { name: "查找款式", exact: true });
  await locator.getByRole("button", { name: `查看款号 ${style!.style_code} 商品信息`, exact: true }).click();
  const productInfoDialog = viewerPage.getByRole("dialog", { name: `款号 ${style!.style_code}`, exact: true });
  await expect(productInfoDialog).toBeVisible();
  const recordsLink = productInfoDialog.getByRole("link", { name: "查看日报记录", exact: true });
  const recordsUrl = new URL((await recordsLink.getAttribute("href"))!, viewerPage.url());
  expect(recordsUrl.pathname).toBe("/products/daily");
  expect(recordsUrl.searchParams.getAll("style_ids")).toEqual([String(style!.style_id)]);
  expect(recordsUrl.searchParams.get("from")).toBe(range.from);
  expect(recordsUrl.searchParams.get("to")).toBe(range.to);
  const recordsResponse = viewerPage.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === "/api/dashboard/sales-records" && url.searchParams.getAll("style_ids").includes(String(style!.style_id));
  });
  await recordsLink.click();
  recordsUrl.searchParams.sort();
  await expect(viewerPage).toHaveURL(actualUrl => {
    actualUrl.searchParams.sort();
    return actualUrl.href === recordsUrl.href;
  });
  expect((await recordsResponse).status()).toBe(200);
  await expect(viewerPage.getByRole("region", { name: "日报记录", exact: true })).toBeVisible();

  // The locator opens source records; the existing stable-ID analysis route remains supported.
  await viewerPage.goto(`/products/${style!.style_id}?from=${range.from}&to=${range.to}`);
  await expect(viewerPage.getByRole("heading", { level: 1, name: style!.standard_name, exact: true })).toBeVisible();
  await expect(viewerPage.getByRole("region", { name: "期间销售趋势", exact: true })).toBeVisible();
  expect(p0Requests).toContain("/api/dashboard/style-ledger");
  expect(p0Requests).toContain("/api/dashboard/sales-records");
  expect(p0Requests).toContain(`/api/dashboard/styles/${style!.style_id}/analysis`);
  expect(p0Requests.some(path=>path.includes("product-ledger")||path.includes("product-card"))).toBe(false);
  for(const viewport of [{width:1440,height:900},{width:768,height:900},{width:390,height:844}]){await viewerPage.setViewportSize(viewport);await viewerPage.reload();await expect(viewerPage.getByRole("heading",{level:1,name:style!.standard_name})).toBeVisible();expect(await viewerPage.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);}
});
