import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { FbaFileUpload } from "./FbaFileUpload";
import { FbaReceiving } from "./FbaReceiving";
import type { FbaScope, FbaState } from "./fbaTypes";

const api=vi.hoisted(()=>({read:vi.fn<(path:string)=>Promise<unknown>>(),write:vi.fn<(path:string,input:{operationKey:string;body:Record<string,unknown>})=>Promise<unknown>>()}));
vi.mock("../../api/client",async original=>({...await original<typeof import("../../api/client")>(),requestApi:api.read,writeApi:api.write}));
const scope={id:"1",warehouse_id:"2",owner_id:"1"} as FbaScope;
const data={identities:[],batches:[{id:"7",scope_id:"1",filename:"SIM receiving"}],references:[],events:[]} as unknown as FbaState;
const analysis={analysis_id:"SIM-analysis",batch_revision:"2",counts:{MATCHED:60,REVIEW:1},groups:[{group_id:"sku-1001",sku_id:"1001",row_count:60,ready:true,selected_units:"7",inventory_delta:"3",added_units:"5",removed_units:"2"}]};
beforeEach(()=>{
 Object.defineProperties(HTMLDialogElement.prototype,{showModal:{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute("open","");}},close:{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute("open");}}});
  api.read.mockReset();api.write.mockReset();
  api.read.mockImplementation((path:string)=>Promise.resolve(path.endsWith("/summary")?{id:"7",scope_id:"1",internal_number:"RCV-7",filename:"SIM receiving",revision:"2",status:"PARTIAL",analysis}:path.includes("/rows?")?{total:"61",items:[]}:path.includes("/receiving-events?")?{total:0,items:[]}:{rows:[]}));
});
function answer(value:unknown){api.write.mockImplementation(path=>Promise.resolve(path.endsWith("/analyze")?analysis:typeof value==="object"&&value&&"id" in value?{revision:"2",filename:"SIM",...value}:value));}
async function reviewed(){await waitFor(()=>expect(api.write.mock.calls.some(([path])=>path.endsWith("/analyze"))).toBe(true));await waitFor(()=>expect(screen.queryByText("正在保存并核对资料，请稍候…")).not.toBeInTheDocument());const button=await screen.findByRole("button",{name:"确认增加 5 件，更正减少 2 件"});await waitFor(()=>expect(button).toBeEnabled());return button;}
function page(canWrite=true,embedded=false,guard?: (value:{dirty:boolean;busy:boolean;unknown:boolean})=>void){
  const router=createMemoryRouter([{path:"/",element:<FbaReceiving data={data} scope={scope} catalog={[]} canWrite={canWrite} embedded={embedded} onGuardChange={guard} refresh={0} reload={()=>undefined}/>}],{initialEntries:[embedded?"/":"/?fba_batch=7"]});
  render(<AuthzGenerationProvider boundary={{principalId:1,roles:[canWrite?"data_manager":"viewer"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><RouterProvider router={router}/></AuthzGenerationProvider>);return router;
}
it("shows task and gross inventory changes then confirms all server groups beyond the loaded page",async()=>{
  answer({status:"COMPLETE",inventory_delta:"3",groups:[{group_id:"sku-1001",state:"SUCCESS",inventory_delta:"3"}]});page();
  const button=await reviewed();
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  await userEvent.click(button);
  await waitFor(()=>expect(api.write.mock.calls.filter(([path])=>!path.endsWith("/analyze"))).toHaveLength(1));
  expect(api.write.mock.calls.find(([path])=>!path.endsWith("/analyze"))?.[1]).toMatchObject({body:{batch_id:"7",expected_revision:"2",analysis_id:"SIM-analysis",contract_version:"fba_receiving_v2",select_all_ready:true}});
  expect(await screen.findByText("所选收货处理完成")).toBeVisible();
});
it("keeps a processing command locked and queries its original operation before recovery",async()=>{
  answer({status:"PROCESSING",groups:[]});page();
  await userEvent.click(await reviewed());
  const query=await screen.findByRole("button",{name:"查询原操作结果"});
  expect(screen.getByRole("button",{name:"确认增加 5 件，更正减少 2 件"})).toBeDisabled();
  const key=api.write.mock.calls.find(([path])=>!path.endsWith("/analyze"))?.[1].operationKey;
  const previous=api.read.getMockImplementation()!;
  api.read.mockImplementation((path:string)=>path===`/api/production/commands/${key}`?Promise.resolve({status:"COMPLETE",inventory_delta:"3",groups:[]}):previous(path));
  await userEvent.click(query);
  expect(await screen.findByText("所选收货处理完成")).toBeVisible();expect(api.write.mock.calls.filter(([path])=>!path.endsWith("/analyze"))).toHaveLength(1);
});
it("preserves read-only access while disabling writes",async()=>{
  page(false);
  expect(await screen.findByRole("button",{name:"确认增加 5 件，更正减少 2 件"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"登记或导入收货"})).toBeDisabled();const analyze=screen.getByRole("button",{name:"重新核对"});expect(analyze).toBeDisabled();(analyze as HTMLButtonElement).disabled=false;fireEvent.click(analyze);expect(api.write).not.toHaveBeenCalled();
});

it("confirms only explicitly selected groups",async()=>{
 const second={group_id:"sku-1002",sku_id:"1002",row_count:1,ready:true,selected_units:"4",inventory_delta:"4",added_units:"4",removed_units:"0"};
 const previous=api.read.getMockImplementation()!;
 api.read.mockImplementation((path:string)=>path.endsWith("/summary")?Promise.resolve({id:"7",scope_id:"1",internal_number:"RCV-7",filename:"SIM receiving",revision:"2",status:"PARTIAL",analysis:{...analysis,groups:[...analysis.groups,second]}}):previous(path));
 api.write.mockImplementation(path=>Promise.resolve(path.endsWith("/analyze")?{...analysis,groups:[...analysis.groups,second]}:{status:"COMPLETE",inventory_delta:"3",groups:[]}));page();
 await userEvent.click(await screen.findByText("本次可确认商品 · 已选 2 项，共 2 项"));
 await userEvent.click(screen.getByRole("checkbox",{name:"商品 1002 · 4 件"}));

 await userEvent.click(screen.getByRole("button",{name:"确认增加 5 件，更正减少 2 件"}));
 await waitFor(()=>expect(api.write.mock.calls.filter(([path])=>!path.endsWith("/analyze"))).toHaveLength(1));
 expect(api.write.mock.calls.find(([path])=>!path.endsWith("/analyze"))?.[1].body.group_ids).toEqual(["sku-1001"]);
 expect(api.write.mock.calls.find(([path])=>!path.endsWith("/analyze"))?.[1].body.select_all_ready).toBeUndefined();
});

it("keeps embedded imports local and reports uncertainty without forcing shipment association",async()=>{
 api.write.mockRejectedValue(new Error("SIM lost upload reply"));
 const guard=vi.fn<(value:{dirty:boolean;busy:boolean;unknown:boolean})=>void>();const router=page(true,true,guard);
 await userEvent.click(screen.getByRole("button",{name:"导入收货表"}));
 await userEvent.type(screen.getByLabelText("本次实收依据",{exact:false}),"SIM signed");await userEvent.type(screen.getByLabelText("尚未入账依据",{exact:false}),"SIM checked ledger");
 await userEvent.upload(screen.getByLabelText("官方CSV或手工收货模板"),new File(["SIM"],"mixed.csv",{type:"text/csv"}));
 await userEvent.click(screen.getByRole("button",{name:"下一步：核对收货"}));
 expect(await screen.findByText("上传结果待核实")).toBeVisible();
 expect(api.write.mock.calls.find(([path])=>!path.endsWith("/analyze"))?.[0]).toBe("/api/production/fba/uploads?scope_id=1&analysis_mode=auto");
 await waitFor(()=>expect(guard).toHaveBeenLastCalledWith(expect.objectContaining({dirty:true,busy:false,unknown:true})));
 expect(router.state.location.search).toBe("");
});

it("continues one original document at position four without changing its reference",async()=>{
 const previous=api.read.getMockImplementation()!;const original={segment_key:"first",mode:"NEW",units:"3",fact_reference:"SIM original line A",evidence:"SIM signed receipt",allocations:[],processed:true};
 api.read.mockImplementation(path=>path.includes('/rows?')?Promise.resolve({total:"1",items:[{source_row:"1",sku_id:"1001",reference:"",business_date:"2026-12-15",quality:"QUALIFIED",quantity:"10",source_document:"SIM original line A",processed_units:"3",remaining_units:"7",selected_units:"0",inventory_delta:"0",category:"REVIEW",issue:"",validation:"",segments:[original],candidates:[],bindings:[]}]}):previous(path));answer({id:"7"});page();
 await userEvent.click(await screen.findByRole('button',{name:'处理此行'}));await userEvent.click(screen.getByRole('button',{name:'增加数量段'}));
 expect(screen.getByLabelText('数量段2原收货单及行引用')).toHaveValue('SIM original line A');expect(screen.getByLabelText('数量段2原单总量')).toHaveValue('10');expect(screen.getByLabelText('数量段2原单数量起点')).toHaveValue('4');expect(screen.getByLabelText('数量段2数量')).toHaveValue('7');
 await userEvent.click(screen.getByRole('button',{name:'应用并重新核对'}));await waitFor(()=>expect(api.write.mock.calls.filter(([path])=>!path.endsWith("/analyze"))).toHaveLength(1));expect(api.write.mock.calls.find(([path])=>!path.endsWith("/analyze"))![1].body.response_projection).toBe("receiving-summary");const decisions=api.write.mock.calls.find(([path])=>!path.endsWith("/analyze"))![1].body.decisions as {segments:unknown[]}[];expect(decisions[0]!.segments[0]).toEqual({...original,processed:undefined});expect(decisions[0]!.segments[1]).toMatchObject({fact_reference:'SIM original line A',fact_start:'4',fact_total:'10',units:'7',distinct_from_sources:[]});
});

it("records explicit comparison to an identical source row for a different original document",async()=>{
 const previous=api.read.getMockImplementation()!;
 api.read.mockImplementation(path=>path.includes('/rows?')?Promise.resolve({total:"1",items:[{source_row:"2",sku_id:"1001",reference:"SIM-FBA",business_date:"2026-12-15",quality:"QUALIFIED",quantity:"3",processed_units:"0",remaining_units:"3",selected_units:"0",inventory_delta:"0",category:"REVIEW",issue:"",validation:"",segments:[],candidates:[],same_source_candidates:["91:2"],bindings:[]}]}):previous(path));answer({id:"7"});page();
 await userEvent.click(await screen.findByRole('button',{name:'处理此行'}));await userEvent.type(screen.getByLabelText('数量段1原收货单及行引用'),'SIM signed document B line 1');await userEvent.click(screen.getByRole('checkbox',{name:'数量段1与资料91:2为两次收货'}));await userEvent.type(screen.getByLabelText('数量段1另一次收货的原单依据'),'SIM two signed originals A and B, distinct acceptance occurrences');
 await userEvent.click(screen.getByRole('button',{name:'应用并重新核对'}));await waitFor(()=>expect(api.write.mock.calls.filter(([path])=>!path.endsWith("/analyze"))).toHaveLength(1));expect(api.write.mock.calls.find(([path])=>!path.endsWith("/analyze"))![1].body.decisions).toEqual([{source_row:'2',segments:[expect.objectContaining({fact_reference:'SIM signed document B line 1',fact_total:'3',fact_start:'1',distinct_from_sources:['91:2']})]}]);
});

it("opens an older receipt on its actual event page without changing record pages",async()=>{
 const NativeRequest=globalThis.Request;vi.stubGlobal("Request",class extends NativeRequest{constructor(input:RequestInfo|URL,init?:RequestInit){super(input,{...init,signal:undefined});}});
 const old={id:"100",batch_id:"7",sku_id:"1001",units:"2",net_units:"2",receipt_reference:"SIM-OLD",business_date:"2026-12-12",linkage_revision:"1",linked_units:"0",linkage_status:"PENDING",link_targets:[]};
 const newer=Array.from({length:50},(_,index)=>({...old,id:String(101+index),receipt_reference:`SIM-NEW-${index}`}));
 api.read.mockImplementation(path=>Promise.resolve(path.includes('/receiving-events?')?{total:51,items:path.includes('page=2')?[old]:newer}:path.endsWith('/summary')?{id:"7",filename:"SIM old",revision:"2",analysis}:path.includes('/rows?')?{total:"0",items:[]}:{rows:[]}));
 const many={...data,batches:Array.from({length:21},(_,index)=>({id:String(7+index),scope_id:"1",filename:`SIM-${index}`,status:"DRAFT"}))} as unknown as FbaState;
 const router=createMemoryRouter([{path:"/",element:<FbaReceiving data={many} scope={scope} catalog={[]} canWrite refresh={0} reload={()=>undefined}/>}],{initialEntries:["/"]});
 render(<AuthzGenerationProvider boundary={{principalId:1,roles:["data_manager"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><RouterProvider router={router}/></AuthzGenerationProvider>);
 await userEvent.click(await screen.findByRole("button",{name:"下一页实收"}));
 await screen.findByText(/SIM-OLD/);
 await userEvent.click(screen.getByRole("button",{name:"补充关联"}));
 await screen.findByRole("dialog");
 expect(await screen.findByText("原接收 #100 · 库存变化0",{}, {timeout:1000})).toBeVisible();expect(screen.getAllByRole("dialog")).toHaveLength(1);await userEvent.click(screen.getByRole("button",{name:"取消"}));expect(screen.queryByText("原接收 #100 · 库存变化0")).not.toBeInTheDocument();await waitFor(()=>expect(screen.getByRole("button",{name:"补充或撤销关联"})).toBeEnabled());expect(screen.queryByText("原接收 #100 · 库存变化0")).not.toBeInTheDocument();await userEvent.click(screen.getByRole("button",{name:"补充或撤销关联"}));expect(screen.getByText("原接收 #100 · 库存变化0")).toBeVisible();await userEvent.click(screen.getByRole("button",{name:"关闭收货办理"}));await waitFor(()=>expect(screen.getByRole("button",{name:"补充关联"})).toHaveFocus());expect(screen.getByText("实收第 2 页")).toBeVisible();expect(screen.getByText("第 1 页")).toBeVisible();
});
it("checks file write permission even if a disabled control is activated",()=>{
 render(<AuthzGenerationProvider boundary={{principalId:1,roles:["viewer"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><FbaFileUpload path="/api/production/fba/uploads?scope_id=1" label="SIM receipt upload" canWrite={false} saved={()=>undefined}/></AuthzGenerationProvider>);
 const file=screen.getByLabelText("SIM receipt upload");expect(file).toBeDisabled();fireEvent.change(file,{target:{files:[new File(["SIM"],"receipt.csv",{type:"text/csv"})]}});const submit=screen.getByRole("button",{name:"上传并预览接收明细"});expect(submit).toBeDisabled();(submit as HTMLButtonElement).disabled=false;fireEvent.click(submit);expect(api.write).not.toHaveBeenCalled();
});

it("edits the selected original binding for a correction whose original source had no number",async()=>{
 const previous=api.read.getMockImplementation()!;api.read.mockImplementation(path=>path.includes("/rows?")?Promise.resolve({total:"1",items:[{source_row:"1",sku_id:"1001",reference:"",business_date:"2026-12-15",quality:"QUALIFIED",quantity:"-4",processed_units:"0",remaining_units:"4",selected_units:"0",inventory_delta:"0",category:"REVIEW",issue:"",validation:"",segments:[],bindings:[],candidates:[{id:"99",units:"5",business_date:"2026-12-14",current_reference:"SIM-LATE",original_reference:"",bindings:[{binding_id:"8",units:"20",received_units:"3"}]}]}]}):previous(path));answer({id:"7"});page();await userEvent.click(await screen.findByRole("button",{name:"处理此行"}));await userEvent.selectOptions(screen.getByLabelText("数量段1原接收记录"),"99");await userEvent.click(screen.getByRole("button",{name:"增加来源分配"}));await userEvent.selectOptions(screen.getByLabelText("数量段1来源1"),"8");await userEvent.type(screen.getByLabelText("数量段1分配1数量"),"-2");await userEvent.click(screen.getByRole("button",{name:"应用并重新核对"}));await waitFor(()=>expect(api.write.mock.calls.find(([path])=>path.includes("receiving-decisions"))).toBeDefined());expect(api.write.mock.calls.find(([path])=>path.includes("receiving-decisions"))![1].body.decisions).toEqual([{source_row:"1",segments:[expect.objectContaining({mode:"CORRECTION",units:"-4",event_id:"99",allocations:[{binding_id:"8",units:"-2"}]})]}]);
});
