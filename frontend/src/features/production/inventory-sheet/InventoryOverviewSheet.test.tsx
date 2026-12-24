import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestApi, writeApi } from '../../../api/client';
import { AuthzGenerationProvider } from '../../../app/AuthzGenerationContext';
import { InventoryOverviewSheet } from './InventoryOverviewSheet';
import type { Quantity, SheetResponse } from './model';

vi.mock('../../../api/client', async importOriginal => ({
  ...await importOriginal<typeof import('../../../api/client')>(),
  requestApi: vi.fn(),
  writeApi: vi.fn(),
}));

const options = {
  today: '2026-11-11', reporting_timezone: 'America/Los_Angeles',
  domestic: [{ warehouse_id: '1', owner_id: '1', warehouse_name: '模拟广州仓', owner_name: '模拟自有', type: 'FACTORY' }],
  fba: [{ id: '1', warehouse_name: '模拟FBA', store_evidence: 'SIMULATED' }],
};

function sheet(date: string, units: string): SheetResponse {
  const values: Record<string, Quantity> = {};
  for (const key of ['production.pending', 'production.pendingReceipt', 'domestic', 'available', 'transit', 'units', 'returns', 'net', 'week.units', 'week.previous.units', 'week.returns', 'week.previous.returns']) {
    values[key] = { value: units, state: 'ready', partial: false, reason: '' };
  }
  return {
    version: date, today: options.today, as_of: date, reporting_timezone: options.reporting_timezone, cumulative_from: date,
    rows: [{ sku_id: '1', style_id: '1', style_code: '1202', sku: '1202-Sand-M', standard_color: 'Sand', standard_size: 'M', values, alert: { level: 'normal', configurable: true } }],
    totals: values, issues: [], resolved_scope: { domestic: { warehouse_id: '1', owner_id: '1', warehouse_name: '模拟广州仓' }, fba: { id: '1' } },
    settings: { revision: '1', style_ids: [], sku_alert_settings: {}, can_manage: true },
    display_styles: [{ id: '1', style_code: '1202', sku_count: 1 }],
  };
}

function open(entry = '/home') {
  const target = new URL(entry, 'http://localhost');
  if (!target.searchParams.has('sheet_view')) target.searchParams.set('sheet_view', 'skus');
  entry = target.pathname + target.search;
  const router = createMemoryRouter([{ path: '/home', element: <AuthzGenerationProvider boundary={{ principalId: 1, siteId: 1, siteConfigVersionId: 1, roles: ['admin'] }} onRevoked={vi.fn()}><InventoryOverviewSheet /></AuthzGenerationProvider> }], { initialEntries: [entry] });
  return render(<RouterProvider router={router} />);
}

it('shows every selected style at once and loads only the expanded style quantities with retry', async () => {
  const template = sheet(options.today, '3');
  const members = Array.from({ length: 21 }, (_, index) => ({ ...template.rows[0]!, sku_id: String(index + 1), style_id: String(index + 1), style_code: `SIM-${1000 + index}`, sku: `SIM-${1000 + index}-Sand-M` }));
  const overview: SheetResponse = { ...template, rows: [], display_styles: members.map(member => ({ id: member.style_id, style_code: member.style_code, sku_count: 1 })), style_summaries: members.map(member => ({ style_id: member.style_id, style_code: member.style_code, sku_count: 1, values: member.values, members: [{ ...member, values: { available: member.values.available! } }] })), settings: { ...template.settings, style_ids: members.map(member => member.style_id) } };
  let fail = true;
  vi.mocked(requestApi).mockImplementation(path => {
    if (path.endsWith('/options')) return Promise.resolve(options);
    if (path.includes('/export?')) return Promise.resolve(new Blob(['fictional workbook']));
    const query = new URL(path, 'http://localhost').searchParams;
    if (query.get('style_id')) {
      if (fail) { fail = false; return Promise.reject(new Error('模拟规格读取失败')); }
      return Promise.resolve({ ...template, rows: members.filter(member => member.style_id === query.get('style_id')) });
    }
    return Promise.resolve(query.get('style_overview') === '1' ? overview : { ...template, rows: members.slice(0, 4), pagination: { page: 1, page_size: 50, total_styles: 21, total_skus: 21, total_pages: 5 } });
  });
  open('/home?sheet_view=styles');
  await screen.findByLabelText('展开款号SIM-1020');
  expect(screen.getAllByLabelText(/^展开款号/)).toHaveLength(21);
  expect(screen.getByText('已展示 21 款')).toBeVisible();
  expect(screen.getByLabelText('库存状态筛选').closest('label')).toHaveAttribute('title', '全部 · 21款 / 21 SKU');
  expect(screen.queryByRole('navigation', { name: '分页' })).not.toBeInTheDocument();
  expect(vi.mocked(requestApi).mock.calls.some(([path]) => path.includes('style_id='))).toBe(false);
  fireEvent.click(screen.getByText('设置款号'));
  const picker = within(await screen.findByRole('dialog', { name: '设置首页展示款号' }));
  expect(picker.getByRole('checkbox', { name: 'SIM-1020' })).toBeChecked();
  fireEvent.click(picker.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByLabelText('展开款号SIM-1020'));
  const detailError = await screen.findByRole('alert');
  expect(detailError).toHaveTextContent('模拟规格读取失败');
  expect(screen.getByLabelText('展开款号SIM-1000')).toBeVisible();
  fireEvent.click(within(detailError).getByRole('button', { name: '重试规格明细' }));
  await screen.findByText('SIM-1020-Sand-M');
  const styleCalls = vi.mocked(requestApi).mock.calls.filter(([path]) => path.includes('style_id='));
  expect(styleCalls).toHaveLength(2);
  expect(styleCalls.every(([path]) => new URL(path, 'http://localhost').searchParams.get('style_id') === '21')).toBe(true);
  const views = within(screen.getByLabelText('款式显示方式'));
  fireEvent.click(views.getByRole('button', { name: '分页明细' }));
  await screen.findByRole('navigation', { name: '分页' });
  expect(screen.getAllByLabelText(/^展开款号/)).toHaveLength(4);
  fireEvent.click(views.getByRole('button', { name: '全部款式' }));
  await screen.findByLabelText('展开款号SIM-1020');
  expect(screen.getAllByLabelText(/^展开款号/)).toHaveLength(21);
  const NativeURL = URL;
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', class extends NativeURL { static override createObjectURL = vi.fn(() => 'blob:fictional-overview'); static override revokeObjectURL = revokeObjectURL; });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  const exportButton = screen.getByLabelText('导出 Excel');
  await waitFor(() => expect(exportButton).toBeEnabled());
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await act(async () => {
      fireEvent.click(exportButton);
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(vi.mocked(requestApi).mock.calls.some(([path]) => path.includes('/export?'))).toBe(true);
    const exportPath = vi.mocked(requestApi).mock.calls.find(([path]) => path.includes('/export?'))![0];
    const exportQuery = new URL(exportPath, 'http://localhost').searchParams;
    expect(exportQuery.get('style_order')?.split(',')).toHaveLength(21);
    expect(exportQuery.has('sku_order')).toBe(false);
    expect(exportQuery.has('style_page')).toBe(false);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fictional-overview');
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
  }
}, 15000);

it('shows pagination above the table and returns to the first page after saving display styles', async () => {
  let selected = ['1', '2'];
  let revision = '1';
  const displayStyles = ['1202', '1303', '1404'].map((style_code, index) => ({ id: String(index + 1), style_code, sku_count: 1 }));
  vi.mocked(requestApi).mockImplementation(path => {
    if (path.endsWith('/options')) return Promise.resolve(options);
    const page = Number(new URL(path, 'http://localhost').searchParams.get('style_page') || '1');
    const value = sheet(options.today, '3');
    value.rows = value.rows.map(row => ({ ...row, style_id: String(page), style_code: displayStyles[page - 1]!.style_code }));
    value.settings = { ...value.settings, style_ids: selected, revision };
    value.display_styles = displayStyles;
    value.pagination = { page, page_size: 1, total_styles: selected.length, total_pages: selected.length, total_skus: selected.length };
    return Promise.resolve(value);
  });
  vi.mocked(writeApi).mockImplementation((_path, options) => {
    selected = (options!.body as { style_ids: string[] }).style_ids;
    revision = '2';
    return Promise.resolve({ style_ids: selected, revision, can_manage: true, sku_alert_settings: {} });
  });
  const first = open('/home?sheet_page=2');
  await screen.findByRole('button', { name: '展开款号1303' });
  await userEvent.click(screen.getByRole('button', { name: '更多' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '设置展示款号' }));
  await userEvent.click(screen.getByRole('checkbox', { name: '1404' }));
  await userEvent.click(screen.getByRole('button', { name: '保存展示款号' }));
  await screen.findByRole('button', { name: '展开款号1202' });
  expect(selected).toEqual(['1', '2', '3']);
  expect(screen.getByText('本页 1 款 / 共 3 款')).toBeVisible();
  const pager = screen.getByRole('navigation', { name: '分页' });
  const table = screen.getByRole('table', { name: '完整库存销售退货总表' });
  expect(pager.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  await userEvent.click(screen.getByRole('button', { name: '下一页' }));
  await screen.findByRole('button', { name: '展开款号1303' });
  await userEvent.click(screen.getByRole('button', { name: '下一页' }));
  await screen.findByRole('button', { name: '展开款号1404' });
  first.unmount();
  open();
  await screen.findByRole('button', { name: '展开款号1202' });
  await userEvent.click(screen.getByRole('button', { name: '更多' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '设置展示款号' }));
  expect(screen.getByRole('checkbox', { name: '1404' })).toBeChecked();
},10000);

it('reads one style page at a time and fetches complete totals only on request', async () => {
  vi.mocked(requestApi).mockImplementation(path => {
    if (path.endsWith('/options')) return Promise.resolve(options);
    const query = new URL(path, 'http://localhost').searchParams;
    if (query.get('totals_only') === '1') return Promise.resolve({version:options.today,totals:sheet(options.today,'99').totals});
    const page=Number(query.get('style_page')||'1'),value=sheet(options.today,String(page));
    value.pagination={page,page_size:20,total_styles:21,total_skus:42};
    value.totals_scope='page';
    value.rows=value.rows.map(row=>({...row,style_id:String(page),style_code:page===1?'1202':'1303',sku:page===1?'1202-Sand-M':'1303-Sand-M'}));
    return Promise.resolve(value);
  });
  open(); await screen.findByRole('button',{name:'展开款号1202'});
  expect(screen.getByText('本页合计')).toBeVisible();
  expect(vi.mocked(requestApi).mock.calls.some(([path])=>path.includes('totals_only'))).toBe(false);
  await userEvent.click(screen.getByRole('button',{name:'全屏查看'}));
  expect(screen.getByRole('navigation',{name:'分页'}).closest('.is-fullscreen')).not.toBeNull();
  await userEvent.click(screen.getByRole('button',{name:'下一页'}));
  await screen.findByRole('button',{name:'展开款号1303'});
  expect(screen.queryByRole('button',{name:'展开款号1202'})).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button',{name:'查看全部合计'}));
  await screen.findByText('全部合计');
  const totalPath=vi.mocked(requestApi).mock.calls.find(([path])=>path.includes('totals_only'))![0];
  expect(new URL(totalPath,'http://localhost').searchParams.has('style_page')).toBe(false);
  await userEvent.click(screen.getByRole('button',{name:'退出全屏'}));
  await userEvent.type(screen.getByRole('textbox',{name:'搜索SKU或款号'}),'1303');
  await waitFor(()=>expect(vi.mocked(requestApi).mock.calls.some(([path])=>{const query=new URL(path,'http://localhost').searchParams;return query.get('q')==='1303'&&query.get('style_page')==='1';})).toBe(true));
  const originalRead=vi.mocked(requestApi).getMockImplementation()!;
  vi.mocked(requestApi).mockImplementation((path,...args)=>new URL(path,'http://localhost').searchParams.get('as_of')==='2026-11-10'?new Promise(()=>{}):originalRead(path,...args));
  fireEvent.change(screen.getByLabelText('统计截止日期'),{target:{value:'2026-11-10'}});
  await waitFor(()=>expect(vi.mocked(requestApi).mock.calls.some(([path])=>path.includes('as_of=2026-11-10')&&!path.includes('totals_only'))).toBe(true));
  expect(vi.mocked(requestApi).mock.calls.some(([path])=>path.includes('as_of=2026-11-10')&&path.includes('totals_only'))).toBe(false);
});

it('deduplicates shared stock reason clauses and links pending inventory to its warehouse', async () => {
  const data=sheet(options.today,'3');
  data.resolved_scope.fba={id:'1',warehouse_id:'2',owner_id:'1'};
  data.stock_status={reports_through:'2026-11-10',pending_count:1,missing_after:true,label:'数据截至 2026/11/10 · 待同步 1 项'};
  data.rows[0]!.values.available={value:'3',partial:true,state:'partial',reason:'资料待补'};
  data.rows.push({...data.rows[0]!,sku_id:'2',sku:'1202-Sand-L',standard_size:'L',values:{...data.rows[0]!.values,available:{value:'3',partial:true,state:'partial',reason:'销售库存待同步；资料待补'}}});
  vi.mocked(requestApi).mockImplementation(url=>Promise.resolve(url.endsWith('/options')?options:data));
  open();
  const stock=await screen.findByRole('button',{name:/查看1202可售库存明细/});
  expect(stock.getAttribute('title')?.match(/资料待补/g)).toHaveLength(1);
  expect(screen.getByRole('link',{name:'核对'})).toHaveAttribute('href','/production/warehouses/2?owner=1&tab=stock&fba_view=updates');
});

beforeEach(() => {
  vi.clearAllMocks();
  const NativeRequest = globalThis.Request;
  vi.stubGlobal('Request', class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      const { signal, ...options } = init ?? {};
      super(input, options);
      if (signal) Object.defineProperty(this, 'signal', { value: signal });
    }
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestIdleCallback', vi.fn().mockReturnValue(1));
  vi.stubGlobal('cancelIdleCallback', vi.fn());
  HTMLElement.prototype.scrollTo = vi.fn();
  window.matchMedia = vi.fn().mockReturnValue({ matches: true });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('shows stock freshness once outside the table and retains concise cell text', async () => {
  const value = sheet(options.today, '39');
  value.stock_status = { reports_through: '2026-11-10', pending_count: 1, missing_after: true, label: '数据截至 2026/11/10 · 待同步 1 项' };
  vi.mocked(requestApi).mockImplementation(url => Promise.resolve(url.endsWith('/options') ? options : value));
  open();
  const label = await screen.findByText(value.stock_status.label);
  expect(label.closest('table')).toBeNull();
  expect(screen.getAllByText(value.stock_status.label)).toHaveLength(1);
  expect(screen.getByRole('button', {name: '展开款号1202'})).toHaveTextContent(/^1202$/);
  await userEvent.click(screen.getByRole('button', {name: '全屏查看'}));
  expect(label).toHaveClass('is-fullscreen');
  expect(label.inert).not.toBe(true);
  expect(screen.getAllByText(value.stock_status.label)).toHaveLength(1);
});

it('shows manual production labels only after expanding the style', async () => {
  const value = sheet(options.today, '21');
  value.rows[0]!.production_statuses = [{ order_id: '5', order_number: 'TEST-5', status: '等待面料' }];
  vi.mocked(requestApi).mockImplementation(url => Promise.resolve(url.endsWith('/options') ? options : value));
  open();
  const expand = await screen.findByRole('button', { name: '展开款号1202' });
  expect(screen.queryByText('等待面料')).not.toBeInTheDocument();
  await userEvent.click(expand);
  const label = await screen.findByText('等待面料');
  expect(label).toHaveAttribute('title', 'TEST-5：等待面料');
  expect(label.closest('tr')).toHaveStyle({ height: '46px' });
});

it('requires an explicit scope when multiple warehouses are available', async () => {
  vi.mocked(requestApi).mockImplementation(url => url.endsWith('/options')
    ? Promise.resolve({ ...options, domestic: [...options.domestic, { ...options.domestic[0], warehouse_id: '2' }] })
    : Promise.resolve(sheet(options.today, '21')));
  const first = open();
  await screen.findByText('查看范围待确定');
  expect(vi.mocked(requestApi).mock.calls.filter(([url]) => url.includes('overview-sheet?'))).toHaveLength(0);
  first.unmount();
  open('/home?domestic_warehouse_id=1&domestic_owner_id=1&fba_scope_id=1');
  await screen.findByRole('button', { name: '展开款号1202' });
  expect(vi.mocked(requestApi).mock.calls.filter(([url]) => url.includes('overview-sheet?'))).toHaveLength(1);
});

it('keeps the previous date and values together until the latest request succeeds', async () => {
  const pending: { date: string; signal?: AbortSignal; resolve: (value: SheetResponse) => void }[] = [];
  vi.mocked(requestApi).mockImplementation((url, init) => {
    if (url.endsWith('/options')) return Promise.resolve(options);
    const date = new URL(url, 'http://localhost').searchParams.get('as_of')!;
    if (date === options.today) return Promise.resolve(sheet(date, '9007199254740993'));
    return new Promise(resolve => pending.push({ date, signal: init?.signal ?? undefined, resolve }));
  });
  open();
  await screen.findByRole('button', { name: '展开款号1202' });
  expect(document.querySelector('.sheet')).toHaveStyle({ '--available-width': '200px' });
  const date = screen.getByLabelText('统计截止日期');
  fireEvent.change(date, { target: { value: '2026-11-09' } });
  await waitFor(() => expect(pending).toHaveLength(1));
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/11');
  expect(screen.getByRole('button', { name: '导出 Excel' })).toBeDisabled();
  fireEvent.change(date, { target: { value: '2026-11-08' } });
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => { pending[1]!.resolve(sheet('2026-11-08', '19')); await Promise.resolve(); });
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/08');
  await act(async () => { pending[0]!.resolve(sheet('2026-11-09', '20')); await Promise.resolve(); });
  expect(pending[0]!.signal?.aborted).toBe(true);
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/08');
  expect(screen.getByRole('button', { name: '导出 Excel' })).toBeEnabled();
});

it('debounces search and renders evidence quantities without explanatory cell text', async () => {
  vi.mocked(requestApi).mockImplementation(url => {
    if (url.endsWith('/options')) return Promise.resolve(options);
    const value = sheet(options.today, '21');
    value.rows[0]!.values.transit = { value: null, state: 'unknown', partial: true, reason: '验收待补', evidence: { label: '待核接收', units: '152' } };
    return Promise.resolve(value);
  });
  open();
  await screen.findByRole('button', { name: '展开款号1202' });
  const input = screen.getByRole('textbox', { name: '搜索SKU或款号' });
  await userEvent.type(input, '1202');
  await waitFor(() => expect(vi.mocked(requestApi).mock.calls.filter(([url]) => url.includes('q=1202'))).toHaveLength(1));
  expect(within(screen.getByRole('table', { name: '完整库存销售退货总表' })).getAllByRole('button', { name: /待核接收明细/ })[0]).toHaveTextContent('152');
  expect(document.querySelector('.sheet-source')).toBeNull();
  expect(screen.queryByRole('combobox', { name: '总表成品仓与货主' })).not.toBeInTheDocument();
});

it('keeps only pending production columns and leaves missing quantities blank without stars', async () => {
  vi.mocked(requestApi).mockImplementation(url => {
    if (url.endsWith('/options')) return Promise.resolve(options);
    const value = sheet(options.today, '21');
    value.rows[0]!.values.domestic = { value: null, state: 'not_ready', partial: true, reason: '此规格未建账' };
    value.rows[0]!.values['week.units'] = { value: '21', state: 'partial', partial: true, reason: '期间缺报' };
    value.rows[0]!.values['week.previous.units'] = { value: '19', state: 'partial', partial: true, reason: '期间缺报' };
    return Promise.resolve(value);
  });
  open();
  await screen.findByRole('button', { name: '展开款号1202' });
  const table = screen.getByRole('table', { name: '完整库存销售退货总表' });
  expect(within(table).getByRole('button', { name: '按待生产排序' })).toBeVisible();
  expect(within(table).getByRole('button', { name: '按待入库排序' })).toBeVisible();
  expect(within(table).queryByRole('button', { name: '按下单数量排序' })).toBeNull();
  expect(within(table).queryByRole('button', { name: '按已生产排序' })).toBeNull();
  expect(within(table).queryByRole('button', { name: '按已入库排序' })).toBeNull();
  expect(table.textContent).not.toMatch(/[∗*—]/);
  expect(within(table).getByRole('button', { name: /查看1202模拟广州仓/ })).toHaveTextContent('');
  expect(within(table).getByRole('button', { name: '查看1202销量2026-11-09至2026-11-11' })).toHaveAttribute('title', '期间缺报');
  expect(vi.mocked(requestApi).mock.calls.some(([url]) => url.includes('summary=1'))).toBe(true);
});

it('restores displayed controls after a failed update and retries the failed conditions', async () => {
  let fail = true;
  vi.mocked(requestApi).mockImplementation(url => {
    if (url.endsWith('/options')) return Promise.resolve(options);
    const date = new URL(url, 'http://localhost').searchParams.get('as_of')!;
    if (date !== options.today && fail) return Promise.reject(new Error('模拟读取失败'));
    return Promise.resolve(sheet(date, '21'));
  });
  open();
  await screen.findByRole('button', { name: '展开款号1202' });
  const date = screen.getByLabelText('统计截止日期');
  fireEvent.change(date, { target: { value: '2026-11-09' } });
  await screen.findByText('更新失败');
  expect(date).toHaveValue(options.today);
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/11');
  fail = false;
  await userEvent.click(screen.getByRole('button', { name: '重试' }));
  await waitFor(() => expect(date).toHaveValue('2026-11-09'));
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/09');
});

it('uses color-only alerts for styles and SKUs, leaves totals plain and opens zero-stock details', async () => {
  const value = sheet(options.today, '0');
  const base = value.rows[0]!;
  value.rows = ['0', '5', '50', '0', '5'].map((available, index) => ({
    ...base, sku_id: String(index + 1), sku: `1202-Sand-${['M', 'L', 'XL', 'S', 'XS'][index]}`,
    standard_size: ['M', 'L', 'XL', 'S', 'XS'][index]!,
    values: { ...base.values, available: { value: available, state: 'ready', partial: false, reason: '模拟库存依据' } },
  }));
  value.settings.sku_alert_settings = { '1': { '4': { threshold: '20', replenish: false }, '5': { threshold: '20', replenish: false } } };
  vi.mocked(requestApi).mockImplementation(url => {
    if (url.endsWith('/options')) return Promise.resolve(options);
    if (url.includes('/details?')) return Promise.resolve({ grouped: false, columns: ['日期', '数量'], rows: [], total: base.values.available, total_rows: 0, page_size: 20, report_provenance: {} });
    return Promise.resolve(value);
  });
  open();
  await userEvent.click(await screen.findByRole('button', { name: '展开款号1202' }));
  const cells = [...document.querySelectorAll('.inventory-sheet > tbody > tr:not(.expanded-row) > td[data-column="available"]')];
  expect(cells[0]).toHaveAttribute('data-alert', 'empty');
  expect(cells[0]).toHaveTextContent('60');
  for (const [size, level, quantity] of [['M', 'empty', ''], ['L', 'low', '5'], ['XL', 'normal', '50'], ['S', 'sold-out', ''], ['XS', 'normal', '5']]) {
    const cell = screen.getByRole('button', { name: new RegExp(`^查看1202-Sand-${size}可售库存明细`) }).closest('td')!;
    expect(cell).toHaveAttribute('data-alert', level);
    expect(cell.textContent).toBe(quantity);
  }
  expect(cells.every(cell => cell.querySelectorAll('button').length === 1 && !cell.querySelector('svg'))).toBe(true);
  const footer = document.querySelector('.inventory-sheet tfoot td[data-column="available"]')!;
  expect(footer).not.toHaveAttribute('data-alert');
  expect(footer.querySelector('button,svg')).toBeNull();
  const zero = screen.getByRole('button', { name: '查看1202-Sand-M可售库存明细，缺货' });
  expect(zero).toHaveAttribute('title', expect.stringContaining('提醒值20件'));
  expect(zero).toHaveAttribute('title', expect.stringContaining('模拟库存依据'));
  await userEvent.click(zero);
  await screen.findByRole('table', { name: '美国FBA可售对应记录' });
  expect(vi.mocked(requestApi).mock.calls.some(([url]) => url.includes('/details?') && url.includes('metric=available') && url.includes('sku_id=1') && url.includes('version=2026-11-11'))).toBe(true);
  await userEvent.click(screen.getByRole('button', { name: '库存提醒设置' }));
  expect(await screen.findByRole('table', { name: 'SKU库存提醒设置' })).toBeVisible();
});

it('shows an expired visited date immediately, validates it before export and restores confirmed data on failure', async () => {
  const clock=vi.spyOn(Date,'now');clock.mockReturnValue(1000);
  let calls = 0;
  let reject: (error: Error) => void = () => {};
  vi.mocked(requestApi).mockImplementation(url => {
    if (url.endsWith('/options')) return Promise.resolve(options);
    calls++;
    const date = new URL(url, 'http://localhost').searchParams.get('as_of')!;
    if (calls <= 2) return Promise.resolve(sheet(date, date === options.today ? '21' : '19'));
    return new Promise((_, fail) => { reject = fail; });
  });
  open();
  await screen.findByRole('button', { name: '展开款号1202' });
  fireEvent.change(screen.getByLabelText('统计截止日期'), { target: { value: '2026-11-09' } });
  await waitFor(() => expect(document.querySelector('.sheet')).toHaveAttribute('aria-busy', 'false'));
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/09');
  clock.mockReturnValue(32000);
  fireEvent.change(screen.getByLabelText('统计截止日期'), { target: { value: options.today } });
  await waitFor(() => expect(calls).toBe(3));
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/11');
  expect(screen.getByRole('button', { name: '查看1202模拟广州仓2026-11-11至2026-11-11' })).toHaveTextContent('21');
  expect(screen.getByRole('button', { name: '导出 Excel' })).toBeDisabled();
  await act(async () => { reject(new Error('缓存核对失败')); await Promise.resolve(); });
  await screen.findByText('更新失败');
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/09');
  expect(screen.getByLabelText('统计截止日期')).toHaveValue('2026-11-09');
});

it.each(['focus', 'visibilitychange'])('replaces expired quantities and clears visited dates on %s', async event => {
  const clock=vi.spyOn(Date,'now');clock.mockReturnValue(1000);
  let calls = 0;
  const pending: ((value: SheetResponse) => void)[] = [];
  vi.mocked(requestApi).mockImplementation(url => {
    if (url.endsWith('/options')) return Promise.resolve(options);
    const date = new URL(url, 'http://localhost').searchParams.get('as_of')!;
    return ++calls <= 2 ? Promise.resolve(sheet(date, '21')) : new Promise(resolve => pending.push(resolve));
  });
  open();
  await screen.findByRole('button', { name: '展开款号1202' });
  fireEvent.change(screen.getByLabelText('统计截止日期'), { target: { value: '2026-11-09' } });
  await waitFor(() => expect(document.querySelector('.sheet')).toHaveAttribute('aria-busy', 'false'));
  clock.mockReturnValue(32000);
  fireEvent.change(screen.getByLabelText('统计截止日期'), { target: { value: options.today } });
  await waitFor(() => expect(pending).toHaveLength(1));
  const fresh = { ...sheet(options.today, '99'), version: 'updated-after-stock-or-report-change' };
  await act(async () => { pending[0]!(fresh); await Promise.resolve(); });
  expect(screen.getByRole('button', { name: '查看1202模拟广州仓2026-11-11至2026-11-11' })).toHaveTextContent('99');
  expect(screen.getByRole('button', { name: '导出 Excel' })).toBeEnabled();
  clock.mockReturnValue(64000);
  fireEvent(event === 'focus' ? window : document, new Event(event));
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => { pending[1]!(fresh); await Promise.resolve(); });
  fireEvent.change(screen.getByLabelText('统计截止日期'), { target: { value: '2026-11-09' } });
  await waitFor(() => expect(pending).toHaveLength(3));
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/11');
  expect(screen.getByRole('button', { name: '导出 Excel' })).toBeDisabled();
});

it.each(['hover', 'focus'])('prefetches only on %s intent and promotes the same request when clicked', async intent => {
  const idle: (() => void)[] = [];
  let finish: (value: SheetResponse) => void = () => {};
  vi.stubGlobal('requestIdleCallback', vi.fn((callback: () => void) => { idle.push(callback); return idle.length; }));
  vi.mocked(requestApi).mockImplementation(url => {
    if (url.endsWith('/options')) return Promise.resolve(options);
    const date = new URL(url, 'http://localhost').searchParams.get('as_of')!;
    return date === options.today ? Promise.resolve(sheet(date, '21')) : new Promise(resolve => { finish = resolve; });
  });
  await act(async () => { open(); await Promise.resolve(); });
  await screen.findByRole('button', { name: '展开款号1202' });
  await act(async () => { idle.forEach(callback => callback()); await Promise.resolve(); });
  expect(vi.mocked(requestApi).mock.calls.filter(([url]) => !url.endsWith('/options'))).toHaveLength(1);
  const previous = screen.getByRole('button', { name: '上一周' });
  if (intent === 'hover') await userEvent.hover(previous);
  else fireEvent.focus(previous);
  await waitFor(() => expect(vi.mocked(requestApi).mock.calls.some(([url]) => url.includes('as_of=2026-11-08'))).toBe(true));
  await userEvent.click(screen.getByRole('button', { name: '上一周' }));
  expect(vi.mocked(requestApi).mock.calls.filter(([url]) => url.includes('as_of=2026-11-08'))).toHaveLength(1);
  expect(screen.getByRole('button', { name: '导出 Excel' })).toBeDisabled();
  await act(async () => { finish(sheet('2026-11-08', '19')); await Promise.resolve(); });
  expect(screen.getByRole('button', { name: '库存明细' })).toHaveTextContent('2026/11/08');
  expect(screen.getByRole('button', { name: '导出 Excel' })).toBeEnabled();
});

it('keeps the same sheet in fullscreen, restores its background on Escape and on unmount', async () => {
  vi.mocked(requestApi).mockImplementation(url => Promise.resolve(url.endsWith('/options') ? options : sheet(options.today, '21')));
  const background = document.createElement('button'); background.textContent = '模拟外部导航'; document.body.append(background);
  const overflow = document.body.style.overflow;
  try {
    document.body.style.overflow = 'scroll';
    const view = open('/home?q=1202');
    await screen.findByRole('button', { name: '收起款号1202' });
    const table = screen.getByRole('table', { name: '完整库存销售退货总表' });
    const calls = vi.mocked(requestApi).mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: '全屏查看' }));
    expect(table.closest('.sheet')).toHaveClass('is-fullscreen');
    expect(table.closest('main')).not.toHaveClass('is-fullscreen');
    expect(screen.getByRole('heading', { name: '库存变动总表' }).closest('header')?.inert).toBe(true);
    expect(screen.getByRole('search', { name: '筛选总表' }).inert).toBe(true);
    expect(screen.getByRole('button', { name: '退出全屏' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: '搜索SKU或款号' })).toHaveValue('1202');
    expect(screen.getByRole('table', { name: '完整库存销售退货总表' })).toBe(table);
    expect(document.body.style.overflow).toBe('hidden'); expect(background.inert).toBe(true);
    expect(vi.mocked(requestApi).mock.calls).toHaveLength(calls);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(table.closest('.sheet')).not.toHaveClass('is-fullscreen');
    expect(screen.getByRole('search', { name: '筛选总表' }).inert).not.toBe(true);
    expect(screen.getByRole('button', { name: '全屏查看' })).toHaveFocus();
    expect(document.body.style.overflow).toBe('scroll'); expect(background.inert).not.toBe(true);
    await userEvent.click(screen.getByRole('button', { name: '全屏查看' }));
    await userEvent.click(screen.getByRole('button', { name: '退出全屏' }));
    expect(table.closest('.sheet')).not.toHaveClass('is-fullscreen');
    expect(screen.getByRole('table', { name: '完整库存销售退货总表' })).toBe(table);
    await userEvent.click(screen.getByRole('button', { name: '全屏查看' })); view.unmount();
    expect(document.body.style.overflow).toBe('scroll'); expect(background.inert).not.toBe(true);
  } finally { background.remove(); document.body.style.overflow = overflow; }
});

it('keeps the book deficit visible when sales have already posted and opens the existing stock route', async () => {
 const data=sheet(options.today,'0');data.resolved_scope.fba={id:'1',warehouse_id:'2',owner_id:'1'};
 data.stock_status={reports_through:options.today,pending_count:0,missing_after:false,negative_sku_count:1,book_deficit_units:'2',label:'当前展示负账面 1 个SKU，缺口2件'};
 vi.mocked(requestApi).mockImplementation(url=>Promise.resolve(url.endsWith('/options')?options:data));open();
 expect(await screen.findByText(data.stock_status.label)).toBeVisible();expect(screen.getByRole('link',{name:'查看缺口'})).toHaveAttribute('href','/production/warehouses/2?owner=1&tab=stock&fba_view=updates');expect(screen.queryByRole('link',{name:'核对'})).not.toBeInTheDocument();expect(writeApi).not.toHaveBeenCalled();
});


it.each([['合成共用成品仓', '合成共用成品仓'], ['', '国内仓']])('uses the resolved warehouse name in the table and detail for %s', async (name, expected) => {
  const data = sheet(options.today, '7');
  data.resolved_scope.domestic.warehouse_name = name;
  vi.mocked(requestApi).mockImplementation(path => {
    if (path.endsWith('/options')) return Promise.resolve(options);
    if (path.includes('/details?')) return Promise.resolve({ grouped: false, columns: [], rows: [], total: data.totals.domestic, total_rows: 0, page_size: 20, report_provenance: {} });
    return Promise.resolve(data);
  });
  open();
  const stock = await screen.findByRole('button', { name: `查看1202${expected}2026-11-11至2026-11-11` });
  expect(stock).toHaveTextContent('7');
  expect(screen.getByRole('button', { name: `按成品仓库存${expected}排序` })).toBeVisible();
  await userEvent.click(stock);
  expect(await screen.findByRole('table', { name: `${expected}库存对应记录` })).toBeVisible();
});
