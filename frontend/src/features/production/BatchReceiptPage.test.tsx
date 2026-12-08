import {act,render,screen,waitFor} from "@testing-library/react";
import {useState} from "react";
import userEvent from "@testing-library/user-event";
import {createMemoryRouter,RouterProvider} from "react-router-dom";
import {afterEach,beforeEach,it,expect,vi} from "vitest";
import {AuthzGenerationProvider} from "../../app/AuthzGenerationContext";
import {BatchReceiptPage,ReceiptBatchEditor} from "./BatchReceiptPage";
const api=vi.hoisted(()=>({read:vi.fn(),write:vi.fn()}));
vi.mock("../../api/client",async original=>({...await original<typeof import("../../api/client")>(),requestApi:api.read,writeApi:api.write}));
afterEach(()=>vi.unstubAllGlobals());
let mixed=false;
const orders=()=>["1","2"].map(id=>({id,business_number:`PO${id}`,system_number:`PO${id}`,revision:"3",status:"CONFIRMED",receipt_warehouse_id:mixed&&id==="2"?"2":"1",receipt_owner_id:"1",expected_units:"20",received_units:"20",lines:[{id:`${id}1`,sku_id:id,sku_label:`款${id}`,expected_units:"20",received_units:"20",actual_units:"0",difference_units:"20"}]}));
beforeEach(()=>{const NativeRequest=globalThis.Request;vi.stubGlobal("Request",class extends NativeRequest {constructor(input:RequestInfo|URL,init?:RequestInit){const {signal,...options}=init||{};super(input,options);if(signal)Object.defineProperty(this,"signal",{value:signal});}});mixed=false;api.read.mockReset();api.write.mockReset();api.read.mockImplementation((path:string)=>{
 if(path.includes("receipt-batches/sources"))return Promise.resolve({id:"receipt-batch",revision:"1:3,2:3",status:"CONFIRMED",receipt_batch:true,lines:orders().flatMap(o=>o.lines.map(l=>({...l,order_label:o.business_number})))});
 if(path.startsWith("/api/production/orders?"))return Promise.resolve({items:orders(),total:2,page:1,page_size:20});
 if(path.includes("availability"))return Promise.resolve({writes_enabled:true,items:[],scopes:["1","2"].map(id=>({warehouse_id:id,owner_id:"1",warehouse_name:`成品仓${id}`,warehouse_type:"OWN",warehouse_status:"ACTIVE"}))});
 return Promise.resolve({items:[],total:0});
});});
function mount(){const router=createMemoryRouter([{path:"/production/orders/receipts/new",element:<BatchReceiptPage canWrite/>},{path:"*",element:<p>来源页面</p>}],{initialEntries:[`/production/orders/receipts/new?return_to=${encodeURIComponent("/production/overview?chain_progress=all")}`]});render(<AuthzGenerationProvider boundary={{principalId:1,roles:["admin"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><RouterProvider router={router}/></AuthzGenerationProvider>);return router;}
async function choose(){await userEvent.click(await screen.findByLabelText("选择 PO1"));await userEvent.click(screen.getByLabelText("选择 PO2"));await userEvent.click(screen.getByRole("button",{name:"开始本批入库"}));}
it("prefills the shared explicit active plan scope, keeps it editable and returns to the source",async()=>{
 const router=mount();await choose();expect(await screen.findByRole("heading",{name:"2 笔订单"})).toBeVisible();expect(screen.getByText("PO1",{exact:true})).not.toBeVisible();await userEvent.click(screen.getByText("查看完整订单编号"));expect(screen.getByText("PO1",{exact:true})).toBeVisible();expect(screen.getByText("PO2",{exact:true})).toBeVisible();const scope=await screen.findByRole("combobox",{name:"本次实收入库仓库"});expect(scope).toHaveValue("1:1");expect(router.state.location.search).toContain("warehouse_id=1");await userEvent.selectOptions(scope,"2:1");expect(scope).toHaveValue("2:1");await userEvent.click(screen.getByRole("button",{name:"取消"}));await screen.findByRole("button",{name:"放弃并离开"}).then(button=>userEvent.click(button));await waitFor(()=>expect(router.state.location.pathname+router.state.location.search).toBe("/production/overview?chain_progress=all"));expect(api.write).not.toHaveBeenCalled();
});
it("requires a scope decision for mixed planned warehouses instead of selecting the only name match",async()=>{
 mixed=true;mount();await choose();expect(await screen.findByRole("combobox",{name:"本次实收入库仓库"})).toHaveValue("");expect(api.write).not.toHaveBeenCalled();
});

it("returns to the exact orders selection after entering batch receipts",async()=>{
 const back="/production/orders?factory=3&q=PO&page=2&progress=all&action_order=1";
 const router=createMemoryRouter([{path:"/production/orders/receipts/new",element:<BatchReceiptPage canWrite/>},{path:"*",element:<p>来源页面</p>}],{initialEntries:[`/production/orders/receipts/new?return_to=${encodeURIComponent(back)}`]});
 render(<AuthzGenerationProvider boundary={{principalId:1,roles:["admin"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><RouterProvider router={router}/></AuthzGenerationProvider>);
 await userEvent.click(await screen.findByRole("link",{name:"返回订单跟进"}));
 expect(router.state.location.pathname+router.state.location.search).toBe(back);
 expect(api.write).not.toHaveBeenCalled();
});

it("shows production plans instead of demand when selecting receipt sources",async()=>{
 const original=api.read.getMockImplementation()! as (path:string)=>Promise<unknown>;
 api.read.mockImplementation((path:string)=>path.startsWith("/api/production/orders?")?Promise.resolve({items:orders().map(o=>({...o,expected_units:"100",lines:o.lines.map(l=>({...l,expected_units:"100",planned_production_units:"70"}))})),total:2,page:1,page_size:20}):original(path));
 mount();await screen.findByRole("columnheader",{name:"计划生产"});
 expect(screen.getAllByRole("cell",{name:"70"})).toHaveLength(2);
 expect(screen.queryByRole("cell",{name:"100"})).not.toBeInTheDocument();
});

it("loads selected order sources before warehouse scopes finish and never asks for full inventory",async()=>{
 const original=api.read.getMockImplementation()!;let finishScopes!:(value:unknown)=>void;
 const scopes=new Promise(resolve=>{finishScopes=resolve;});
 api.read.mockImplementation((path:string)=>path==="/api/production/inventory/availability?projection=scopes"?scopes:path==="/api/production/inventory/availability"?new Promise(()=>undefined):original(path) as Promise<unknown>);
 const router=createMemoryRouter([{path:"*",element:<BatchReceiptPage canWrite/>}],{initialEntries:["/production/orders/receipts/new?orders=1:3,2:3&warehouse_id=1&owner_id=1"]});
 render(<AuthzGenerationProvider boundary={{principalId:1,roles:["admin"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><RouterProvider router={router}/></AuthzGenerationProvider>);
 await waitFor(()=>expect(api.read.mock.calls.some(([p])=>String(p).includes("receipt-batches/sources?"))).toBe(true));
 expect(api.read.mock.calls.some(([p])=>p==="/api/production/inventory/availability")).toBe(false);
 expect(screen.queryByRole("combobox",{name:"本次实收入库仓库"})).not.toBeInTheDocument();
 finishScopes({writes_enabled:true,items:[],scopes:[{warehouse_id:"1",owner_id:"1",warehouse_name:"成品仓1",warehouse_type:"OWN",warehouse_status:"ACTIVE"}]});
 expect(await screen.findByRole("combobox",{name:"本次实收入库仓库"})).toHaveValue("1:1");
 expect(api.write).not.toHaveBeenCalled();
});

it("retains entered receipt quantities across a failed warehouse refresh and recovery",async()=>{
 const stock={writes_enabled:true,items:[],scopes:[{warehouse_id:"1",owner_id:"1",warehouse_name:"成品仓1",owner_name:"自有",warehouse_type:"OWN",warehouse_status:"ACTIVE"}]};
 const retry=vi.fn();let update!:(value:{current:boolean;error?:string;refresh?:number})=>void;
 function Editor(){const [state,setState]=useState<{current:boolean;error?:string;refresh?:number}>({current:true});update=setState;return <ReceiptBatchEditor orders="1:3,2:3" warehouse="1" owner="1" stock={stock} stockCurrent={state.current} stockError={state.error} retryStock={retry} catalog={[]} refresh={state.refresh||0} canWrite close={()=>undefined} onDraftSaved={()=>undefined} selectionUrl="/production/orders/receipts/new?factory=1"/>;}
 const router=createMemoryRouter([{path:"*",element:<Editor/>}]);
 render(<AuthzGenerationProvider boundary={{principalId:1,roles:["admin"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><RouterProvider router={router}/></AuthzGenerationProvider>);
 await screen.findByRole("combobox",{name:"本次实收入库仓库"});await userEvent.click(screen.getByRole("button",{name:"下一步"}));
 const amount=await screen.findByRole("textbox",{name:"PO1 / 款1本次合格"});await userEvent.type(amount,"7");
 act(()=>update({current:false,error:"仓库读取暂不可用"}));
 expect(amount).toHaveValue("7");expect(amount.closest("[inert]")).not.toBeNull();
 await userEvent.click(screen.getByRole("button",{name:"重新读取"}));expect(retry).toHaveBeenCalledTimes(1);
 act(()=>update({current:true}));expect(amount).toHaveValue("7");expect(amount.closest("[inert]")).toBeNull();
 const original=api.read.getMockImplementation()!;api.read.mockImplementation((path:string)=>path.includes("receipt-batches/sources")?Promise.reject(new Error("来源订单读取暂不可用")):original(path) as Promise<unknown>);
 act(()=>update({current:true,refresh:1}));await screen.findByText(/来源订单读取暂不可用/);
 expect(amount).toHaveValue("7");expect(amount.closest("[inert]")).not.toBeNull();expect(screen.getByRole("link",{name:"重新选择来源订单"})).toHaveAttribute("href","/production/orders/receipts/new?factory=1");
 expect(api.write).not.toHaveBeenCalled();
});
