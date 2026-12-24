const scopeState = vi.hoisted(() => ({ scopes: [] as {id:number; seller_account_display_name:string; marketplace_scope_code:string}[] }));
vi.mock("../../api/client", async importOriginal => {
  const original = await importOriginal<typeof import("../../api/client")>();
  return { ...original, requestApi: (path:string, options?: Parameters<typeof original.requestApi>[1]) => path.endsWith("/capabilities") ? Promise.resolve({scopes:scopeState.scopes}) : original.requestApi(path, options) };
});
vi.mock("./CatalogSetup", () => ({ CatalogSetup: () => <div>初始化状态面板</div> }));
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CatalogHomePage } from "./CatalogHomePage";

describe("CatalogHomePage", () => {
  beforeEach(() => { scopeState.scopes = []; });
  afterEach(() => vi.unstubAllGlobals());
  it.each(["focus", "refresh"])("refreshes an uninitialized tab after another tab approves the catalog through %s", async trigger => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ catalog: null }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ catalog: { catalog_publication_revision: 1, version_number: 1, styles: [], skus: [] } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<MemoryRouter><CatalogHomePage canManage={false} /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "商品主档尚未初始化" })).toBeVisible();
    if (trigger === "focus") fireEvent.focus(window);
    else await userEvent.click(screen.getByRole("button", { name: "刷新商品主档" }));
    expect(await screen.findByRole("heading", { name: "当前主档尚无商品" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "商品主档尚未初始化" })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("shows the explicit uninitialized state", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ catalog: null }), { status: 200 }))));
    render(<MemoryRouter><CatalogHomePage canManage={false} /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "商品主档尚未初始化" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "生成候选" })).not.toBeInTheDocument();
  });

  it("switches between product cards and the batch table", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ catalog: { catalog_publication_revision: 3, catalog_version_id: 4, version_number: 2, skus: [], styles: [{ revision: 1, seller_sku_count: 3, source_summary: { first_seen_date: "2026-06-01", latest_seen_date: "2026-07-03", observation_count: 8, source_report_count: 2 }, standard_name: "经典衬衫", status: "enabled", style_code: "2301", style_id: 8, variant_count: 2 }] } }), { status: 200 }))));
    render(<MemoryRouter><CatalogHomePage canManage={false} /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("heading", { name: "经典衬衫" })).toBeVisible());
    expect(screen.getByText("已启用", { selector: "article span" })).toBeVisible();
    expect(screen.queryByText("初始化状态面板")).not.toBeInTheDocument();
    expect(screen.getAllByText("款号").length).toBeGreaterThan(0);
    expect(screen.queryByText("系统身份 STYLE #8")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "快速查看 2301" })).toBeVisible();
    expect(screen.getByText("3", { selector: "dd" })).toBeVisible();
    await userEvent.click(screen.getByText("目录信息", { selector: "summary" }));
    expect(screen.getByText("已批准目录 V2 · 发布修订 3")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "批量表格" }));
    expect(screen.getByRole("columnheader", { name: "Seller SKU" })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "款号" })).toBeVisible();
    expect(screen.getByRole("link", { name: "2301" })).toHaveAttribute("href", "/catalog/styles/8");
  });

  it("retains an accurately named source choice when multiple report sources are available", async () => {
    scopeState.scopes = [
      { id: 7, seller_account_display_name: "卖家来源甲", marketplace_scope_code: "amazon_us" },
      { id: 9, seller_account_display_name: "卖家来源乙", marketplace_scope_code: "amazon_us" },
    ];
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(() => Promise.resolve(new Response(JSON.stringify({ catalog: { version_number: 1, catalog_publication_revision: 1, skus: [], styles: [] } }), { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    render(<MemoryRouter><CatalogHomePage canManage /></MemoryRouter>);
    const source = await screen.findByRole("combobox", { name: "商品报表来源" });
    await waitFor(() => expect(source).toBeEnabled());
    expect(source).toHaveValue("7");
    await userEvent.selectOptions(source, "9");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toContain("report_source_scope_id=9");
    expect(source).toHaveValue("9");
  });
});

it("reads only the selected store and preserves the store on product links", async () => {
  scopeState.scopes = [{id:7,seller_account_display_name:"广州店",marketplace_scope_code:"amazon_us"}];
  const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>().mockResolvedValue(new Response(JSON.stringify({catalog:{version_number:1,catalog_publication_revision:1,skus:[],styles:[{style_id:8,style_code:"2301",standard_name:"广州衬衫",status:"enabled",variant_count:1,seller_sku_count:1,source_summary:{}}]}}),{status:200}));
  vi.stubGlobal("fetch",fetchMock);
  render(<MemoryRouter><CatalogHomePage canManage={false}/></MemoryRouter>);
  expect(await screen.findByRole("heading",{name:"广州衬衫"})).toBeVisible();
  expect(screen.queryByRole("combobox",{name:"商品报表来源"})).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox",{name:"商品店铺"})).not.toBeInTheDocument();
  expect(fetchMock.mock.calls[0]?.[0]).toContain("report_source_scope_id=7");
  expect(screen.getByRole("link",{name:"查看 2301 商品卡"})).toHaveAttribute("href","/catalog/styles/8?scope=7");
});
it("rejects an inaccessible store without falling back to the global catalog", async () => {
  scopeState.scopes = [{id:7,seller_account_display_name:"广州店",marketplace_scope_code:"amazon_us"}];
  const fetchMock = vi.fn(); vi.stubGlobal("fetch",fetchMock);
  render(<MemoryRouter initialEntries={["/catalog?scope=99"]}><CatalogHomePage canManage={false}/></MemoryRouter>);
  expect(await screen.findByText("店铺不存在或无权访问。")).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();
});


it.each(['cards', 'table', 'drawer'])('retains no-store ownership, report scope and store on the %s detail link', async view => {
  scopeState.scopes = [{ id: 7, seller_account_display_name: '广州店', marketplace_scope_code: 'amazon_us' }];
  const style = { style_id: 8, style_code: '9703', standard_name: '合成无店铺商品', status: 'active', variant_count: 1, seller_sku_count: 0, revision: 1, source_summary: {} };
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return Promise.resolve(new Response(JSON.stringify(url.includes('/styles/8?') ? { style, skus: [], permissions: { can_edit: false } } : { catalog: { version_number: 1, catalog_publication_revision: 1, skus: [], styles: [style] } }), { status: 200 }));
  }));
  render(<MemoryRouter initialEntries={['/catalog?scope=7&store_id=1&ownership=unassigned']}><CatalogHomePage canManage={false} /></MemoryRouter>);
  await screen.findByRole('heading', { name: '合成无店铺商品' });
  if (view === 'table') await userEvent.click(screen.getByRole('button', { name: '批量表格' }));
  if (view === 'drawer') await userEvent.click(screen.getByRole('button', { name: '快速查看 9703' }));
  const link = await screen.findByRole('link', { name: view === 'drawer' ? '打开完整商品卡' : '查看 9703 商品卡' });
  const target = new URL(link.getAttribute('href')!, 'http://localhost');
  expect(target.pathname).toBe('/catalog/styles/8');
  expect(Object.fromEntries(target.searchParams)).toEqual({ scope: '7', store_id: '1', ownership: 'unassigned' });
});
