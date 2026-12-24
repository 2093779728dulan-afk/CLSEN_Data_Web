import { render, fireEvent, screen, waitFor, cleanup } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mock=vi.hoisted(()=>({request:vi.fn(),load:vi.fn()}));
vi.mock('../api/client.ts',()=>({requestApi:mock.request}));
vi.mock('./AuthzGenerationContext.tsx',()=>({useAuthzGeneration:()=>({generation:1})}));
vi.mock('../features/products/productAnalyticsApi',()=>({loadStyleLedger:mock.load}));
vi.mock('../features/catalog/catalogApi',()=>({listCatalogCategories:()=>Promise.resolve([])}));
vi.mock('../features/products/salesAnalysisApi.ts',()=>({loadSalesAnalysis:mock.load}));
vi.mock('../features/products/ProductDetailAnalysisView.tsx',()=>({ProductDetailAnalysisView:()=> <p>mocked presentation only</p>}));
import {useStoreSelection} from './useStoreSelection';
import {setBusinessStore} from '../api/businessStore';
import {ProductLedgerPage} from '../features/products/ProductLedgerPage';
import {ProductDetailPage} from '../features/products/ProductDetailPage';
const observations:string[]=[];
function CanonicalProbe({ ledger = false }: { ledger?: boolean }){
 const location=useLocation();const stores=useStoreSelection(7,1);
 if(observations.at(-1)!==location.search) observations.push(location.search);
 // Bound this diagnostic at eight URL transitions; no live requests or open-ended loop.
 return observations.length<8&&!stores.loading?(ledger ? <ProductLedgerPage today='2026-12-22'/> : <ProductDetailPage today='2026-12-22'/>):<p>bounded diagnostic</p>;
}
function SwitchProbe(){const stores=useStoreSelection(7,1);return <button disabled={stores.loading} onClick={()=>stores.choose('12')}>switch</button>;}
beforeEach(()=>{
 observations.length=0;mock.request.mockReset();mock.load.mockReset().mockImplementation(()=>new Promise(()=>{}));
 const NativeRequest=globalThis.Request;
 vi.stubGlobal('Request',class extends NativeRequest{constructor(input:RequestInfo|URL,init?:RequestInit){super(new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,'http://localhost'),{...init,signal:undefined});}});
 mock.request.mockImplementation((path:string,options?:RequestInit)=>{
  if(path==='/api/stores')return Promise.resolve({configured:true,items:[{store_id:11,display_name:'SIM-GZ'},{store_id:12,display_name:'SIM-WH'}]});
  if(path==='/api/stores/current'){const id=Number(new Headers(options?.headers).get('X-Store-Id')??11);return Promise.resolve({store_id:id,display_name:'SIM-'+id,authorization_stamp:'synthetic-'+id,report_source_scope_id:id+10});}
  throw new Error('Unapproved test request '+path);
 });
});
afterEach(()=>{cleanup();setBusinessStore(undefined);vi.unstubAllGlobals();});
it.each([false,true])('analysis canonical URL settles while retaining selected store (ledger=%s)',async(ledger)=>{
 const router=createMemoryRouter([{path:'*',element:<CanonicalProbe ledger={ledger}/>}],{initialEntries:[`${ledger ? '/products/daily' : '/products/501'}?store_id=11&from=2026-09-01&to=2026-09-30`]});
 render(<RouterProvider router={router}/>);
 await waitFor(()=>expect(mock.load).toHaveBeenCalled());
 await waitFor(()=>expect(new URLSearchParams(router.state.location.search).get('store_id')).toBe('11'));

 router.dispose();
 expect(observations.length,'URL should settle instead of reaching diagnostic eight-transition cap').toBeLessThan(8);
});
it('switching analysis details should return list and clear old product IDs',async()=>{
 const router=createMemoryRouter([{path:'*',element:<SwitchProbe/>}],{initialEntries:['/products/501?store_id=11&sku_id=901&catalog_version=52&group_key=old']});
 render(<RouterProvider router={router}/>);
 await waitFor(()=>expect(screen.getByText('switch')).not.toBeDisabled());fireEvent.click(screen.getByText('switch'));
 await waitFor(()=>expect(new URLSearchParams(router.state.location.search).get('store_id')).toBe('12'));
 console.info('BOUNDARY_AFTER_SWITCH',router.state.location.pathname+router.state.location.search);
 router.dispose();
 expect(router.state.location.pathname).toBe('/products');
 expect(new URLSearchParams(router.state.location.search).has('sku_id')).toBe(false);
});
