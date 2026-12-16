import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { ProductionCorrectionDialog, ProductionReceiptPending, type ProductionPendingPage } from "./OrderProduction";
import { OrderCompletionAction } from "./OrderCompletionAction";
import type { Document } from "./types";
const api=vi.hoisted(()=>({read:vi.fn(),write:vi.fn()}));
vi.mock("../../api/client",async original=>({...await original<typeof import("../../api/client")>(),requestApi:api.read,writeApi:api.write}));
let sequence=910;
let data:ProductionPendingPage;
const review={groups:[{order_id:"21",order_number:"SIM-21",status:"READY",preview_hash:"simhash",current_revision:"6",current_lines:[{id:"301",sku_id:"1001",produced_units:"120",received_units:"0",production_direct_units:"0",production_unreceived_units:"120",tracking_state:"OPEN"}],lines:[{order_line_id:"301",sku_label:"SIM-Blue-M",before_produced_units:"120",after_produced_units:"80",before_unreceived_units:"120",after_unreceived_units:"80"}]}]};
const result={operation_token:"unused",status:"COMPLETED",groups:[{order_id:"21",status:"APPLIED",revision:"7"}],counts:{applied:1,rejected:0,no_change:0,not_processed:0}};
beforeEach(()=>{
 data={summary:{order_count:"1",line_count:"1",pending_units:"120",review_line_count:"0"},items:[{order_id:"21",order_line_id:"301",sku_id:"1001",sku_label:"SIM-Blue-M",order_number:"SIM-21",order_revision:"6",produced_units:"120",received_units:"0",production_direct_units:"0",production_unreceived_units:"120",tracking_state:"OPEN",production_completion_state:"COMPLETED"}],page:1,page_size:50,total:1};
 api.read.mockReset();api.write.mockReset();api.read.mockResolvedValue(data);api.write.mockImplementation((path:string)=>Promise.resolve(path.endsWith("/preview")?review:result));
});
function show(element:React.ReactNode){const router=createMemoryRouter([{path:"*",element}],{initialEntries:["/production/orders?progress=active"]});render(<AuthzGenerationProvider boundary={{principalId:1,roles:["data_manager"],siteId:++sequence,siteConfigVersionId:1}} onRevoked={()=>undefined}><RouterProvider router={router}/></AuthzGenerationProvider>);}
function dialog(){show(<ProductionCorrectionDialog search={new URLSearchParams()} returnFocus={null} close={()=>undefined} saved={()=>undefined}/>);}
async function fill(){await userEvent.click(await screen.findByRole("checkbox",{name:"选择 SIM-21 · SIM-Blue-M"}));await userEvent.type(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 真实累计"}),"80");await userEvent.type(screen.getByRole("textbox",{name:"更正原因"}),"SIM corrected factory report");}
it("keeps completed pending receipts visible independently of the active list",async()=>{
 show(<ProductionReceiptPending search={new URLSearchParams({progress:"active",factory:"3"})} canWrite refresh={0}/>);
 await screen.findByRole("table",{name:"订单产品待入库"});expect(screen.getByText("已完成")).toBeVisible();
 const link=screen.getByRole("link",{name:"登记入库"});expect(link).toHaveAttribute("href",expect.stringContaining("line=301"));expect(link).toHaveAttribute("href",expect.stringContaining("operation=guided"));
 expect(api.read.mock.calls[0]?.[0]).not.toContain("progress=");expect(api.read.mock.calls[0]?.[0]).toContain("factory=3");expect(api.write).not.toHaveBeenCalled();
});
it("submits explicit accumulated corrections only after preview and never calls stock commands",async()=>{
 dialog();await fill();await userEvent.click(screen.getByText("粘贴数量与逐产品说明"));await userEvent.click(screen.getByText("逐产品补充说明（可选）"));await userEvent.type(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 补充说明"}),"SIM product evidence");await userEvent.click(screen.getByRole("button",{name:"核对数量变化"}));await userEvent.click(await screen.findByRole("button",{name:"确认更正1张订单"}));
 await screen.findByText("本批更正已完成");expect(api.write).toHaveBeenCalledTimes(2);
 expect(api.write.mock.calls[1]?.[1]).toMatchObject({body:{orders:[{order_id:"21",expected_revision:"6",preview_hash:"simhash",lines:[{order_line_id:"301",sku_id:"1001",produced_units:"80"}]}]}});
 expect(api.write.mock.calls[1]?.[1]).toMatchObject({body:{orders:[{lines:[{reason:"SIM product evidence"}]}]}});
 expect(api.write.mock.calls.some(([p])=>String(p).includes("/inventory/"))).toBe(false);
});
it("requires explicit unproduced acknowledgement before filling all selected with zero",async()=>{
 dialog();await userEvent.click(await screen.findByRole("checkbox",{name:"选择 SIM-21 · SIM-Blue-M"}));await userEvent.click(screen.getByText("批量填写"));
 expect(screen.getByRole("button",{name:"将已选填为0"})).toBeDisabled();await userEvent.click(screen.getByRole("checkbox",{name:"已核实所选规格实际未生产（允许填0）"}));await userEvent.click(screen.getByRole("button",{name:"将已选填为0"}));expect(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 真实累计"})).toHaveValue("0");expect(api.write).not.toHaveBeenCalled();
});
it("rechecks latest sources while preserving the entered quantity and reason",async()=>{
 dialog();await fill();await userEvent.click(screen.getByRole("button",{name:"刷新所选依据"}));await screen.findByText("所选来源已刷新，原累计输入及原因已保留，请再次核对数量变化。");
 expect(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 真实累计"})).toHaveValue("80");expect(screen.getByRole("textbox",{name:"更正原因"})).toHaveValue("SIM corrected factory report");expect(screen.queryByRole("button",{name:"确认更正1张订单"})).not.toBeInTheDocument();
});
it("queries an unknown original batch result without creating another confirmation",async()=>{
 api.write.mockImplementation((path:string)=>path.endsWith("/preview")?Promise.resolve(review):Promise.reject(new Error("SIM connection lost")));
 dialog();await fill();await userEvent.click(screen.getByRole("button",{name:"核对数量变化"}));await userEvent.click(await screen.findByRole("button",{name:"确认更正1张订单"}));await screen.findByText("保存结果待核实，已锁定当前输入");expect(screen.getByRole("textbox",{name:"更正原因"})).toBeDisabled();api.read.mockImplementation((path:string)=>Promise.resolve(path.includes("/commands/")?result:data));await userEvent.click(screen.getByRole("button",{name:"查询原操作结果"}));await screen.findByText("本批更正已完成");expect(api.write).toHaveBeenCalledTimes(2);expect(api.read.mock.calls.some(([p])=>String(p).includes("/commands/"))).toBe(true);
});
it("allows a user to finish below the target with a reason and no quantity mutation",async()=>{
 const order={id:"21",status:"CONFIRMED",revision:"6",production_completion_state:"OPEN",production_completion_ready:false,lines:[{id:"301",sku_id:"1001",sku_label:"SIM-Blue-M",expected_units:"100",produced_units:"80",received_units:"60"}]} as Document;
 show(<OrderCompletionAction order={order} canWrite saved={()=>undefined} reload={()=>undefined}/>);await userEvent.click(screen.getByRole("button",{name:"确认完成"}));
 const form=screen.getByRole("dialog",{name:"确认生产完成"});const confirm=within(form).getByRole("button",{name:"确认本单生产已完成"});expect(confirm).toBeDisabled();await userEvent.type(within(form).getByLabelText("结束 / 恢复原因"),"SIM factory finished at 80");await userEvent.click(confirm);
 await waitFor(()=>expect(api.write).toHaveBeenCalledTimes(1));expect(api.write.mock.calls[0]?.[0]).toBe("/api/production/orders/21/complete-production");expect(api.write.mock.calls[0]?.[1]).toMatchObject({body:{expected_revision:"6",reason:"SIM factory finished at 80"}});expect((api.write.mock.calls[0]?.[1] as {body:{lines?:unknown}}).body.lines).toBeUndefined();
});

function withdrawal(){show(<ProductionCorrectionDialog intent="WITHDRAW_MISREPORT" search={new URLSearchParams()} returnFocus={null} close={()=>undefined} saved={()=>undefined}/>);}
it("opens withdrawal from the pending card only for a writer",async()=>{
 show(<ProductionReceiptPending search={new URLSearchParams()} canWrite refresh={0}/>);
 await userEvent.click(screen.getByRole("button",{name:"批量撤回误报"}));await screen.findByRole("dialog",{name:"批量撤回误报"});
 expect(await screen.findByRole("checkbox",{name:"选择 SIM-21 · SIM-Blue-M"})).not.toBeChecked();expect(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 本次撤回"})).toHaveValue("");
 expect(api.read.mock.calls.some(([p])=>String(p).includes("view=pending"))).toBe(true);expect(api.write).not.toHaveBeenCalled();
});
it("mixes all and partial withdrawal with server-bound quantities and no stock command",async()=>{
 const second={...data.items[0]!,order_id:"22",order_line_id:"302",order_number:"SIM-22",received_units:"30",production_direct_units:"10",production_unreceived_units:"80"};data={...data,items:[data.items[0]!,second],total:2};
 const reviewed={groups:[{...review.groups[0]!,lines:[{...review.groups[0]!.lines[0]!,after_produced_units:"0",after_unreceived_units:"0",withdraw_units:"120"}]},{order_id:"22",order_number:"SIM-22",status:"READY",preview_hash:"second",lines:[{order_line_id:"302",sku_label:"SIM-Blue-M",before_produced_units:"120",after_produced_units:"100",before_unreceived_units:"80",after_unreceived_units:"60",withdraw_units:"20"}]}]};
 api.read.mockResolvedValue(data);api.write.mockImplementation((path:string)=>Promise.resolve(path.endsWith("/preview")?reviewed:{...result,groups:[{order_id:"21",status:"APPLIED"},{order_id:"22",status:"APPLIED"}]}));withdrawal();
 await userEvent.click(await screen.findByRole("button",{name:"选择本页"}));await userEvent.click(screen.getByRole("button",{name:"SIM-21 · SIM-Blue-M 撤回全部"}));await userEvent.type(screen.getByRole("textbox",{name:"SIM-22 · SIM-Blue-M 本次撤回"}),"20");await userEvent.type(screen.getByRole("textbox",{name:"更正原因"}),"SIM verified misreport");
 await userEvent.click(screen.getByRole("button",{name:"核对撤回结果"}));await userEvent.click(await screen.findByRole("button",{name:"确认撤回140件"}));await screen.findByText("本批撤回已完成");
 const body=(api.write.mock.calls[1]![1] as {body:{intent:string;orders:{lines:unknown[]}[]}}).body;expect(body.intent).toBe("WITHDRAW_MISREPORT");expect(body.orders.map((o:{lines:unknown[]})=>o.lines)).toEqual([[{order_line_id:"301",sku_id:"1001",withdraw_units:"120"}],[{order_line_id:"302",sku_id:"1001",withdraw_units:"20"}]]);expect(api.write.mock.calls.some(([p])=>String(p).includes("/inventory/"))).toBe(false);
});
it("protects manual withdrawal values before bulk all and rejects exceeding the pending quantity",async()=>{
 withdrawal();await userEvent.click(await screen.findByRole("checkbox",{name:"选择 SIM-21 · SIM-Blue-M"}));const field=screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 本次撤回"});await userEvent.type(field,"20");await userEvent.click(screen.getByRole("button",{name:"将已选填为全部"}));const overwrite=screen.getByRole("dialog",{name:"覆盖已填写的撤回数量？"});await userEvent.click(within(overwrite).getByRole("button",{name:"取消"}));expect(field).toHaveValue("20");
 await userEvent.clear(field);await userEvent.type(field,"121");expect(screen.getByText("最多可撤回120件")).toBeVisible();await userEvent.type(screen.getByRole("textbox",{name:"更正原因"}),"SIM reason");api.write.mockResolvedValue({groups:[{order_id:"21",status:"REJECTED",issue:{message:"SIM quantity exceeds pending"}}]});await userEvent.click(screen.getByRole("button",{name:"核对撤回结果"}));await screen.findByText("SIM quantity exceeds pending");expect(screen.getByRole("button",{name:"确认撤回0件"})).toBeDisabled();
});
it("preserves withdrawal input after rebase and requires the changed limit to be reviewed",async()=>{
 api.write.mockResolvedValue({groups:[{...review.groups[0]!,status:"REJECTED",current_lines:[{...review.groups[0]!.current_lines[0]!,received_units:"30",production_unreceived_units:"90"}]}]});withdrawal();await userEvent.click(await screen.findByRole("checkbox",{name:"选择 SIM-21 · SIM-Blue-M"}));await userEvent.click(screen.getByRole("button",{name:"将已选填为全部"}));await userEvent.type(screen.getByRole("textbox",{name:"更正原因"}),"SIM reason");await userEvent.click(screen.getByRole("button",{name:"刷新所选依据"}));await screen.findByText("所选来源已刷新，原撤回数量及原因已保留，请再次核对数量变化。");
 expect(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 本次撤回"})).toHaveValue("120");expect(screen.getByText("最多可撤回90件")).toBeVisible();expect(screen.queryByRole("button",{name:/确认撤回/})).not.toBeInTheDocument();
});
it("keeps the cross-page selection and treats blank selected quantities as unchanged",async()=>{
 const second={...data.items[0]!,order_id:"22",order_line_id:"302",order_number:"SIM-22"};api.read.mockImplementation((p:string)=>Promise.resolve({...data,items:p.includes("page=2&")?[second]:data.items,total:51}));withdrawal();await userEvent.click(await screen.findByRole("checkbox",{name:"选择 SIM-21 · SIM-Blue-M"}));await userEvent.click(screen.getByRole("button",{name:"SIM-21 · SIM-Blue-M 撤回全部"}));await userEvent.click(screen.getByRole("button",{name:"下一页"}));await userEvent.click(await screen.findByRole("checkbox",{name:"选择 SIM-22 · SIM-Blue-M"}));await userEvent.click(screen.getByRole("button",{name:"查看已选 2单 / 2项"}));
 expect(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 本次撤回"})).toHaveValue("120");expect(screen.getAllByText(/1项未填写/).length).toBeGreaterThan(0);await userEvent.type(screen.getByRole("textbox",{name:"更正原因"}),"SIM reason");await userEvent.click(screen.getByRole("button",{name:"核对撤回结果"}));await waitFor(()=>expect(api.write).toHaveBeenCalledTimes(1));expect((api.write.mock.calls[0]![1] as {body:{orders:unknown[]}}).body.orders).toHaveLength(1);
});
it("queries an unknown withdrawal result using the original operation key",async()=>{
 api.write.mockImplementation((p:string)=>p.endsWith("/preview")?Promise.resolve({groups:[{...review.groups[0]!,lines:[{...review.groups[0]!.lines[0]!,withdraw_units:"20"}]}]}):Promise.reject(new Error("SIM response lost")));withdrawal();await userEvent.click(await screen.findByRole("checkbox",{name:"选择 SIM-21 · SIM-Blue-M"}));await userEvent.type(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 本次撤回"}),"20");await userEvent.type(screen.getByRole("textbox",{name:"更正原因"}),"SIM reason");await userEvent.click(screen.getByRole("button",{name:"核对撤回结果"}));await userEvent.click(await screen.findByRole("button",{name:"确认撤回20件"}));await screen.findByText("保存结果待核实，已锁定当前输入");const key=(api.write.mock.calls[1]![1] as {operationKey:string}).operationKey;
 api.read.mockImplementation((p:string)=>Promise.resolve(p===`/api/production/commands/${key}`?result:data));await userEvent.click(screen.getByRole("button",{name:"查询原操作结果"}));await screen.findByText("本批撤回已完成");expect(api.write).toHaveBeenCalledTimes(2);
});
it("confirms only the ready order and preserves the rejected withdrawal without claiming all done",async()=>{
 const second={...data.items[0]!,order_id:"22",order_line_id:"302",order_number:"SIM-22"};data={...data,items:[data.items[0]!,second],total:2};api.read.mockResolvedValue(data);
 api.write.mockImplementation((p:string)=>Promise.resolve(p.endsWith("/preview")?{groups:[{order_id:"21",status:"REJECTED",issue:{message:"SIM invalid pending quantity"}},{...review.groups[0]!,order_id:"22",lines:[{...review.groups[0]!.lines[0]!,order_line_id:"302",withdraw_units:"20"}]}]}:{...result,groups:[{order_id:"22",status:"APPLIED"}]}));withdrawal();await userEvent.click(await screen.findByRole("button",{name:"选择本页"}));await userEvent.type(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 本次撤回"}),"121");await userEvent.type(screen.getByRole("textbox",{name:"SIM-22 · SIM-Blue-M 本次撤回"}),"20");await userEvent.type(screen.getByRole("textbox",{name:"更正原因"}),"SIM reason");await userEvent.click(screen.getByRole("button",{name:"核对撤回结果"}));await screen.findByText("SIM invalid pending quantity");expect(screen.getByRole("region",{name:"生产更正预览"})).toHaveFocus();await userEvent.click(screen.getByRole("button",{name:"确认撤回20件"}));await screen.findByText("已完成本次撤回，剩余1项未处理");
 expect(screen.getByRole("checkbox",{name:"选择 SIM-21 · SIM-Blue-M"})).toBeChecked();expect(screen.getByRole("textbox",{name:"SIM-21 · SIM-Blue-M 本次撤回"})).toHaveValue("121");expect((api.write.mock.calls[1]![1] as {body:{orders:{order_id:string}[]}}).body.orders.map(o=>o.order_id)).toEqual(["22"]);
});
