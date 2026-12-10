import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import type { ReactNode } from "react";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { ReceiptPanel } from "./WorkbenchOperations";
import { OrderProgressDialog } from "./OrderProgressDialog";
import type { Document } from "./types";
const api=vi.hoisted(()=>({read:vi.fn<(path:string)=>Promise<unknown>>(),write:vi.fn<(path:string,options:{body:Record<string,unknown>})=>Promise<unknown>>()}));
vi.mock("../../api/client",async original=>({...await original<typeof import("../../api/client")>(),requestApi:api.read,writeApi:api.write}));
const order:Document={id:"1",revision:"3",system_number:"SIM-1",business_number:"模拟订单",status:"CONFIRMED",notes:"",business_date:"2026-12-09",actual_units:"0",received_units:"70",receipt_warehouse_id:"1",receipt_owner_id:"1",lines:[{id:"11",sku_id:"1001",sku_label:"模拟SKU",expected_units:"100",actual_units:"0",difference_units:"100",produced_units:"120",received_units:"70",production_direct_units:"0"}]};
const stock={items:[],writes_enabled:true,scopes:[{warehouse_id:"1",owner_id:"1",warehouse_name:"模拟成品仓",warehouse_type:"OWN",warehouse_status:"ACTIVE",owner_name:"模拟货主"}]};
function mount(node:ReactNode){render(<RouterProvider router={createMemoryRouter([{path:"*",element:<AuthzGenerationProvider boundary={{principalId:1,roles:["admin"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}>{node}</AuthzGenerationProvider>}])}/>);}
beforeEach(()=>{api.read.mockReset();api.write.mockReset();api.read.mockResolvedValue({revision:"0",items:[{id:"default-0",label:"车缝中",active:true}]});api.write.mockImplementation(path=>Promise.resolve(path.endsWith("preview")?{id:"20",revision:"1",preview_hash:"hash",impacts:[]}:path.endsWith("production-progress")?order:{id:"20",revision:"1",status:"DRAFT"}));});
afterEach(cleanup);
it("fills actual remaining stock, keeps manual changes and never posts just by filling",async()=>{
 mount(<ReceiptPanel guided order={order} stock={stock} canWrite saved={()=>undefined}/>);
 await userEvent.click(screen.getByRole("button",{name:"填入待入库数"}));
 const input=screen.getByLabelText("模拟SKU本次合格");expect(input).toHaveValue("50");expect(api.write).not.toHaveBeenCalled();
 await userEvent.clear(input);await userEvent.type(input,"30");await userEvent.click(screen.getByRole("button",{name:"填入待入库数"}));expect(input).toHaveValue("30");
 await userEvent.click(screen.getByRole("button",{name:"核对并确认"}));await screen.findByRole("button",{name:"确认本次入库"});
 expect(api.write.mock.calls[0]![1].body.lines).toEqual([expect.objectContaining({units:"30",production_allocations:[{order_line_id:"11",units:"30"}]})]);expect(api.write.mock.calls.some(([path])=>path.endsWith("/confirm"))).toBe(false);
});
it("permits manual receipt above the suggestion without a plan warning",async()=>{
 mount(<ReceiptPanel guided order={order} stock={stock} canWrite saved={()=>undefined}/>);
 fireEvent.change(screen.getByLabelText("模拟SKU本次合格"),{target:{value:"55"}});
 expect(screen.queryByText(/本次超收|本单已完成入库/)).not.toBeInTheDocument();
 await userEvent.click(screen.getByRole("button",{name:"核对并确认"}));await screen.findByRole("button",{name:"确认本次入库"});expect(api.write.mock.calls[0]![1].body.lines).toEqual([expect.objectContaining({units:"55"})]);
});
it("submits only the new production amount and leaves other quantities unchanged",async()=>{
 const original={...order,lines:order.lines!.map(line=>({...line,produced_units:"40"}))};
 mount(<OrderProgressDialog order={original} catalog={[]} returnFocus={null} close={()=>undefined} saved={()=>undefined}/>);
 await userEvent.type(screen.getByLabelText("模拟SKU 本次新增完成数量"),"35");
 expect(screen.getByRole("table",{name:"批量生产进度"})).toHaveTextContent("75");
 await userEvent.click(screen.getByRole("button",{name:"核对并保存进度"}));
 await waitFor(()=>expect(api.write).toHaveBeenCalled());expect(api.write.mock.calls[0]![1].body.lines).toEqual([{order_line_id:"11",produced_delta:"35"}]);
});
it("saves shared custom status presets without changing production quantities",async()=>{
 mount(<OrderProgressDialog order={order} catalog={[]} returnFocus={null} close={()=>undefined} saved={()=>undefined}/>);
 await userEvent.click(screen.getByText("状态预设",{selector:"summary"}));await userEvent.click(await screen.findByRole("button",{name:"管理预设"}));
 await userEvent.click(screen.getByRole("button",{name:"添加预设"}));await userEvent.type(screen.getByLabelText("预设名称 2"),"等辅料");await userEvent.click(screen.getByRole("button",{name:"保存预设"}));
 await waitFor(()=>expect(api.write).toHaveBeenCalled());expect(api.write.mock.calls[0]![0]).toBe("/api/production/production-status-presets");expect(api.write.mock.calls[0]![1].body.items).toEqual([expect.objectContaining({label:"车缝中"}),expect.objectContaining({label:"等辅料"})]);
});

it("chooses a custom production status without submitting quantities or saving from the search field",async()=>{
 mount(<OrderProgressDialog order={order} catalog={[]} returnFocus={null} close={()=>undefined} saved={()=>undefined}/>);
 const status=screen.getByRole("combobox",{name:"模拟SKU 生产状态"});await userEvent.click(status);
 await userEvent.type(screen.getByRole("searchbox",{name:"搜索模拟SKU 生产状态"}),"等辅料");await userEvent.keyboard("{Escape}");
 expect(api.write).not.toHaveBeenCalled();expect(screen.getByRole("button",{name:"核对并保存进度"})).toBeDisabled();
 await userEvent.click(status);await userEvent.type(screen.getByRole("searchbox",{name:"搜索模拟SKU 生产状态"}),"等辅料");await userEvent.keyboard("{Enter}");
 expect(status).toHaveTextContent("等辅料");expect(api.write).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole("button",{name:"核对并保存进度"}));
 await waitFor(()=>expect(api.write).toHaveBeenCalled());expect(api.write.mock.calls[0]![1].body.lines).toEqual([{order_line_id:"11",production_status:"等辅料"}]);
});

it("selects editable progress rows and advances quantity entry without submitting",async()=>{
 const original={...order,lines:[
  {...order.lines![0]!,produced_units:"40"},
  {...order.lines![0]!,id:"12",sku_id:"1002",sku_label:"已关闭SKU",tracking_state:"CLOSED" as const},
  {...order.lines![0]!,id:"13",sku_id:"1003",sku_label:"待登记SKU",produced_units:null},
 ]};
 mount(<OrderProgressDialog order={original} catalog={[]} returnFocus={null} close={()=>undefined} saved={()=>undefined}/>);
 const all=screen.getByRole("checkbox",{name:"选择全部可更新规格"});
 expect(all).toBeChecked();expect(screen.getByRole("checkbox",{name:"批量填写 已关闭SKU"})).toBeDisabled();
 await userEvent.click(all);expect(screen.getByRole("checkbox",{name:"批量填写 模拟SKU"})).not.toBeChecked();
 await userEvent.click(screen.getByRole("checkbox",{name:"批量填写 模拟SKU"}));expect(all).toBePartiallyChecked();
 await userEvent.click(screen.getByText("批量填写",{exact:true}));
 await userEvent.type(screen.getByLabelText("给已选规格填写同一数量"),"35");
 await userEvent.click(screen.getByRole("button",{name:"填入已选"}));
 const first=screen.getByLabelText("模拟SKU 本次新增完成数量"),last=screen.getByLabelText("待登记SKU 累计实际生产数量");
 expect(first).toHaveValue("35");expect(last).toHaveValue("");
 await userEvent.click(first);await userEvent.keyboard("{Enter}");expect(last).toHaveFocus();expect(api.write).not.toHaveBeenCalled();
 await userEvent.type(last,"7");await userEvent.click(screen.getByRole("button",{name:"核对并保存进度"}));
 await waitFor(()=>expect(api.write).toHaveBeenCalled());
 expect(api.write.mock.calls[0]![1].body.lines).toEqual([{order_line_id:"11",produced_delta:"35"},{order_line_id:"13",produced_units:"7"}]);
});

it("keeps a manually edited zero-suggestion row visible in a multi-order receipt",async()=>{
 const source={...order,lines:order.lines!.map(line=>({...line,produced_units:"70",order_id:"1",order_label:"模拟订单",receipt_factory_name:"模拟工厂"}))};
 mount(<ReceiptPanel guided receiptBatch selectBatchOrders order={source} stock={stock} canWrite saved={()=>undefined}/>);
 await userEvent.click(screen.getByText(/选择订单 ·/,{selector:"summary"}));
 await userEvent.click(screen.getByRole("checkbox",{name:/选择订单1/}));
 await userEvent.click(screen.getByText(/暂无待入库/,{selector:"summary"}));
 const input=screen.getByLabelText("模拟SKU本次合格");await userEvent.type(input,"5");expect(screen.getByLabelText("模拟SKU本次合格")).toHaveValue("5");
});
