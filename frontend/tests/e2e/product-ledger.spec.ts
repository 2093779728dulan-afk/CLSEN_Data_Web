import { expect, test, type Page, type Route } from "@playwright/test";

const metric=(value:number|string|null,state="observed",partial=false)=>({denominator:null,expected_days:31,is_partial:partial,null_reason:state==="missing_report"?"no_observed_reports":null,numerator:null,observed_days:state==="missing_report"?0:31,source_completeness:partial?"partial":"complete",value,value_state:state});
const block=(report_type:string)=>({confirmed_distinct_rows:1,coverage_from:"2026-07-25",coverage_to:"2026-08-24",dedup_decision_rate:"1.000000",dedup_status:"complete",duplicate_of_rows:0,eligible_rows:1,excluded_rows:0,expected_days:31,identity_decision_rate:"1.000000",identity_status:"complete",mapped_rows:1,mapping_rate:"1.000000",missing_days:0,published_days:31,report_coverage_rate:"1.000000",report_type,unique_rows:1,unmatched_rows:0,unresolved_rows:0});
const totals={conversion_denominator:10,conversion_numerator:2,returns:0,sales:"120.00",sessions:10,units:2};
const ledger={coverage:{scope:"site",business:block("business_report"),returns:block("return_report")},direction:"desc",page:1,page_size:50,permissions:{can_approve_high_risk:false,can_approve_normal:false,can_download_original:false,can_manage_catalog:false,can_submit:false,can_view_catalog_history:true,can_view_evidence_history:true},provenance:{catalog_version:7,catalog_version_id:"7",consistent_as_of:"2026-08-24T10:00:00Z",effective_return_basis:"event_date",fact_basis:"current",fact_cutoff_at:"2026-08-24T09:00:00Z",from:"2026-07-25",identity_source:"p0_catalog",identity_version_id:"7",publication_refs:{members:[],members_digest:"sha256:x",members_digest_version:"publication_refs_jcs_v1",mode:"current",snapshot_id:null},reporting_timezone:"America/Los_Angeles",return_basis:"event_date",return_dedup_snapshot_id:"1",site_config_version_id:"2",to:"2026-08-24",trend_effective_return_basis:null},reconciliation:{scope:"site",metric_status:{conversion:"evaluable",returns:"evaluable",sales:"evaluable",sessions:"evaluable",units:"evaluable"},source_totals:totals,mapped_totals:totals,unmatched_totals:totals,excluded_totals:totals,duplicate_totals:totals,unresolved_duplicate_totals:{...totals,units:null}},rows:[{color_count:3,latest_report_date:"2026-08-24",metrics:{units:metric(2),sales:metric("120.00"),returns:metric(0,"zero",true),sessions:metric(10),conversion:metric("0.200000")},size_count:9,sku_count:10,source_title_count:3,standard_name:"标准轻量夹克",status:"enabled",style_code:"10001",style_id:"501"}],sort:"units",total_rows:1};

async function install(page:Page){await page.route((url)=>url.pathname.startsWith("/api/"),async(route:Route)=>{const path=new URL(route.request().url()).pathname;if (path==="/api/stores") return route.fulfill({ json: { configured: false, items: [] } });
if(path==="/api/auth/me")return route.fulfill({json:{id:1,username:"viewer",display_name:"查看人员",roles:["viewer"]}});if(path==="/api/data-calendar/site-context")return route.fulfill({json:{site_id:1,site_code:"US",display_name:"美国站",site_config_version_id:2,source_timezone:"America/Los_Angeles",reporting_timezone:"America/Los_Angeles",currency_code:"USD"}});if(path==="/api/catalog/categories")return route.fulfill({json:{categories:[]}});if(path==="/api/dashboard/style-ledger")return route.fulfill({json:ledger});return route.fulfill({json:{}});});}

for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 900 }, { width: 390, height: 844 }]) test(`direct product ledger is usable at ${viewport.width}px`, async ({ page }) => {
  await page.setViewportSize(viewport); await install(page);
  await page.goto("/products?from=2026-07-25&to=2026-08-24&search=夹克&unknown=drop");
  const locator = page.getByRole("dialog", { name: "查找款式", exact: true });
  await expect(locator).toBeVisible();
  await page.getByRole("button", { name: "查看款号 10001 商品信息" }).click();
  await expect(page.getByText("标准轻量夹克", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "查看日报记录", exact: true })).toHaveAttribute("href", /style_ids=501/);
  await page.getByRole("button", { name: "关闭商品信息" }).click();
  await locator.getByRole("button", { name: "关闭对话框", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "经营数据核对" })).toBeVisible();
  await page.getByRole("button", { name: "数据核对", exact: true }).click();
  await expect(page.getByRole("rowheader", { name: "待判定重复" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
