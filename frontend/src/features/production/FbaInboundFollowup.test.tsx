import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { WarehouseTransit } from "./WarehouseTransit";
const api=vi.hoisted(()=>({read:vi.fn<(path:string)=>Promise<unknown>>()}));
vi.mock("../../api/client",async original=>({...await original<typeof import("../../api/client")>(),requestApi:api.read}));
vi.mock("./ArrivalVerification",()=>({ArrivalVerificationWindow:({item}:{item:{id:string;fba_reference_id?:string}})=><output aria-label="接收范围">{item.id}:{item.fba_reference_id}</output>}));
const item={id:"5",label:"SIM-SHIP",shipped_units:"100",received_units:"40",settled_units:"0",reference_numbers:"FBA-SIM-1",shipment_count:"1",transport_status:"IN_TRANSIT",source_names:"虚构普通仓",orders:[{order_id:"8",order_number:"SIM-ORDER"}],references:[{id:"12",reference_number:"FBA-SIM-1"}]};
beforeEach(()=>{api.read.mockReset();api.read.mockImplementation(path=>Promise.resolve({items:path.includes("group=order")?[{...item,id:"8",label:"SIM-ORDER"}]:[item],total:1,page:1,page_size:20}));});
afterEach(cleanup);
function mount(query="",canWrite=true){render(<MemoryRouter initialEntries={[`/production/warehouses/2?tab=transit&owner_id=1${query}`]}><AuthzGenerationProvider boundary={{principalId:1,roles:[canWrite?"admin":"viewer"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><WarehouseTransit record={{id:"2",name:"SIM FBA",type:"FBA",status:"ACTIVE",revision:"1",region:"",address:"",operator:"",contact:"",phone:"",country:"US",notes:"",timezone:"",seller_account:"",marketplace:"",factory_ids:[]}} owner="1" canWrite={canWrite} refresh={0}/></AuthzGenerationProvider></MemoryRouter>);}
it("shows default paged FBA follow-up with direct order and reference selection",async()=>{
 mount();const table=await screen.findByRole("table",{name:"FBA到仓进度"});expect(table).toHaveTextContent("SIM-ORDER");expect(table).toHaveTextContent("60");expect(table).toHaveTextContent("运输中");
 expect(api.read.mock.calls).toHaveLength(1);expect(api.read.mock.calls[0]![0]).toContain("projection=followup");
 await userEvent.click(within(table).getByRole("button",{name:"接收"}));expect(screen.getByLabelText("接收范围")).toHaveTextContent("5:12");
});
it("keeps other SKUs pending when one SKU is over-received",async()=>{
 api.read.mockResolvedValue({items:[{...item,shipped_units:"120",received_units:"102",pending_units:"20",overreceived_units:"2"}],total:1,page:1,page_size:20});mount();
 const table=await screen.findByRole("table",{name:"FBA到仓进度"});expect(table).toHaveTextContent("102");expect(table).toHaveTextContent("20");expect(table).toHaveTextContent("超收 2 待核");expect(table).not.toHaveTextContent("18");
});
it("keeps multi-reference shipment totals once and asks only for the unknown reference",async()=>{
 api.read.mockResolvedValue({items:[{...item,reference_numbers:"FBA-A, FBA-B",references:[{id:"12",reference_number:"FBA-A"},{id:"13",reference_number:"FBA-B"}]}],total:1,page:1,page_size:20});mount();
 const table=await screen.findByRole("table",{name:"FBA到仓进度"});expect(within(table).getAllByText("100")).toHaveLength(1);expect(screen.getByRole("button",{name:"接收"})).toBeDisabled();
 await userEvent.click(screen.getByRole("combobox",{name:"SIM-SHIP 接收货件"}));await userEvent.click(screen.getByRole("option",{name:"FBA-B"}));await userEvent.click(screen.getByRole("button",{name:"接收"}));expect(screen.getByLabelText("接收范围")).toHaveTextContent("5:13");
});

it("clears a removed reference from the receiving action after the list updates",async()=>{
 let updated=false;
 api.read.mockImplementation(()=>Promise.resolve({items:[{...item,reference_numbers:updated?"FBA-A, FBA-C":"FBA-A, FBA-B",references:[{id:"12",reference_number:"FBA-A"},{id:updated?"14":"13",reference_number:updated?"FBA-C":"FBA-B"}]}],total:1,page:1,page_size:20}));
 mount();await screen.findByRole("table",{name:"FBA到仓进度"});
 await userEvent.click(screen.getByRole("combobox",{name:"SIM-SHIP 接收货件"}));await userEvent.click(screen.getByRole("option",{name:"FBA-B"}));expect(screen.getByRole("button",{name:"接收"})).toBeEnabled();
 updated=true;await userEvent.selectOptions(screen.getByRole("combobox",{name:"接收状态"}),"partial");await screen.findByText("FBA-A, FBA-C");
 expect(screen.getByRole("combobox",{name:"SIM-SHIP 接收货件"})).toHaveTextContent("选择货件");expect(screen.getByRole("button",{name:"接收"})).toBeDisabled();
});

it("formats order references without empty separators and omits single-page navigation",async()=>{
 api.read.mockResolvedValue({items:[{...item,id:"8",label:"SIM-ORDER",reference_numbers:"; FBA-A; ; FBA-B"}],total:1,page:1,page_size:20});
 mount("&inbound_group=order");await screen.findByRole("table",{name:"FBA到仓进度"});expect(screen.getByText("FBA-A · FBA-B")).toBeVisible();
 expect(screen.getByText("共 1 个来源订单")).toBeVisible();expect(screen.queryByRole("button",{name:"下一页"})).not.toBeInTheDocument();
});
it("switches to source orders and returns to their filtered shipments",async()=>{
 mount();await screen.findByRole("table",{name:"FBA到仓进度"});await userEvent.click(screen.getByRole("button",{name:"按来源订单"}));await screen.findByRole("button",{name:"查看货件"});
 await userEvent.click(screen.getByRole("button",{name:"查看货件"}));await waitFor(()=>expect(api.read.mock.calls.at(-1)![0]).toContain("order_id=8"));
});
it("waits for Chinese composition and retains scope and SKU filters",async()=>{
 mount("&sku_id=1001");await screen.findByRole("table",{name:"FBA到仓进度"});const input=screen.getByRole("searchbox",{name:"搜索FBA货件、订单或SKU"});
 fireEvent.compositionStart(input);fireEvent.change(input,{target:{value:"体验订单"}});fireEvent.submit(screen.getByRole("search",{name:"查找到仓货件"}));await new Promise(resolve=>setTimeout(resolve,350));expect(api.read.mock.calls).toHaveLength(1);
 fireEvent.compositionEnd(input);await waitFor(()=>expect(decodeURIComponent(api.read.mock.calls.at(-1)![0])).toContain("q=体验订单"));expect(api.read.mock.calls.at(-1)![0]).toContain("sku_id=1001");
});
it("retains unknown attribution, hides receipt writes for viewers and supports legacy details",async()=>{
 api.read.mockImplementation(path=>Promise.resolve({items:path.includes("projection=followup")?[{...item,received_units:null}]:[],total:1,page:1,page_size:20}));mount("",false);await screen.findByRole("table",{name:"FBA到仓进度"});expect(screen.getAllByText("待核")).toHaveLength(2);expect(screen.queryByRole("button",{name:"接收"})).not.toBeInTheDocument();
 await userEvent.click(screen.getByRole("button",{name:"更多到仓操作"}));await userEvent.click(screen.getByRole("menuitem",{name:"运输明细"}));await waitFor(()=>expect(api.read.mock.calls.some(([path])=>path.includes("direction=incoming"))).toBe(true));
});

it("keeps outgoing shipments available through the compact follow-up menu",async()=>{
 api.read.mockImplementation(path=>Promise.resolve({items:path.includes("projection=followup")?[item]:[],total:1,page:1,page_size:20}));
 mount("&sku_id=1001");await screen.findByRole("table",{name:"FBA到仓进度"});
 expect(screen.getByRole("button",{name:"按货件"})).toHaveAttribute("aria-pressed","true");
 await userEvent.click(screen.getByRole("button",{name:"更多到仓操作"}));
 await userEvent.click(screen.getByRole("menuitem",{name:"已发出"}));
 await waitFor(()=>expect(api.read.mock.calls.some(([path])=>path.includes("direction=outgoing")&&path.includes("warehouse_id=2")&&path.includes("owner_id=1")&&path.includes("sku_id=1001"))).toBe(true));
 expect(await screen.findByRole("heading",{name:"从本仓发出的运输"})).toBeVisible();
});
