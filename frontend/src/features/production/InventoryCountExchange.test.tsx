import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { InventoryCountExchange } from "./InventoryCountExchange";

const api = vi.hoisted(() => ({read: vi.fn<typeof import("../../api/client").requestApi>(), write: vi.fn<typeof import("../../api/client").writeApi>()}));
vi.mock("../../api/client", async original => ({...await original<typeof import("../../api/client")>(),requestApi:api.read,writeApi:api.write}));
const row = {row:2,sku_id:"11",sku_label:"SIM-S",quality:"QUALIFIED",quality_label:"合格",units:"5",before_units:"0",delta_units:"5",expected_balance_revision:"7"};
const result = {filename:"SIM.xlsx",warehouse_id:"2",owner_id:"1",warehouse_name:"SIM仓",rows:[row],issues:[],unchanged_rows:3,source_digest:"a".repeat(64)};
const saved = vi.fn(), guard = vi.fn();
function mount(canWrite = true) { return render(<AuthzGenerationProvider boundary={{principalId:1,roles:[canWrite?"data_manager":"viewer"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><RouterProvider router={createMemoryRouter([{path:"*",element:<InventoryCountExchange warehouse="2" owner="1" canWrite={canWrite} saved={saved} onGuard={guard}/>}])}/></AuthzGenerationProvider>); }
async function upload() {await userEvent.click(screen.getByRole("button",{name:"导入盘点"}));await userEvent.upload(screen.getByLabelText("选择导出的库存表"),new File(["SIM"],"SIM.xlsx",{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));await screen.findByText(/SIM仓/);}
beforeEach(() => {vi.clearAllMocks();api.write.mockResolvedValue(result);});

it("lets viewers export the entire scope without a write entry", () => {
 mount(false);
 expect(screen.getByRole("link",{name:"导出库存"})).toHaveAttribute("href","/api/production/inventory/count-exchange/export?warehouse_id=2&owner_id=1");
 expect(screen.queryByRole("button",{name:"导入盘点"})).not.toBeInTheDocument();
 expect(api.write).not.toHaveBeenCalled();
});
it("keeps an unchanged roundtrip from creating a draft or changing inventory", async () => {
 api.write.mockResolvedValue({...result,rows:[]});mount();await upload();
 expect(screen.getByText("没有需要调整的数量")).toBeVisible();
 expect(screen.getByRole("button",{name:"保存草稿并核对"})).toBeDisabled();
 expect(api.write).toHaveBeenCalledTimes(1);
});
it("requires an explicit FBA confirmation and sends absolute quantities and revisions", async () => {
 api.write.mockResolvedValueOnce({...result,fba_scope_id:"7",fba_revision:"4"}).mockResolvedValueOnce({});mount();await upload();
 expect(api.write).toHaveBeenCalledTimes(1);
 await userEvent.type(screen.getByLabelText("盘点依据"),"SIM count");
 await userEvent.click(screen.getByRole("button",{name:"确认调整库存"}));
 await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
 expect(api.write.mock.calls[1]![0]).toBe("/api/production/fba/commands/stocktake");
 expect(api.write.mock.calls[1]![1]!.body).toMatchObject({scope_id:"7",expected_revision:"4",lines:[{sku_id:"11",units:"5",balance_revision:"7"}]});
});
it("keeps domestic import, draft, server preview and confirmation distinct", async () => {
 api.write.mockResolvedValueOnce(result).mockResolvedValueOnce({id:"31",revision:"1"}).mockResolvedValueOnce({expected_revision:"1",preview_hash:"b".repeat(64)}).mockResolvedValueOnce({});
 mount();await upload();await userEvent.type(screen.getByLabelText("盘点依据"),"SIM count");
 await userEvent.click(screen.getByRole("button",{name:"保存草稿并核对"}));
 await screen.findByText(/服务端已重新核对/);
 expect(saved).not.toHaveBeenCalled();
 expect(api.write.mock.calls[1]![1]!.body).toMatchObject({warehouse_id:"2",owner_id:"1",kind:"ADJUST",lines:[{sku_id:"11",units:"5",quality:"QUALIFIED",purpose:"COUNT",expected_balance_revision:"7"}]});
 expect(api.write.mock.calls[2]![0]).toBe("/api/production/inventory/documents/31/preview");
 await userEvent.click(screen.getByRole("button",{name:"确认调整库存"}));
 await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
 expect(api.write.mock.calls[3]![0]).toBe("/api/production/inventory/documents/31/confirm");
 expect(api.write.mock.calls[3]![1]!.body).toMatchObject({preview_hash:"b".repeat(64)});
});
it("locks an uncertain confirmation and queries the original operation without reposting", async () => {
 api.write.mockResolvedValueOnce({...result,fba_scope_id:"7",fba_revision:"4"}).mockRejectedValueOnce(new Error("SIM connection lost"));api.read.mockResolvedValue({});
 mount();await upload();await userEvent.type(screen.getByLabelText("盘点依据"),"SIM count");await userEvent.click(screen.getByRole("button",{name:"确认调整库存"}));
 await screen.findByText("保存结果待核实，已锁定当前输入");expect(screen.getByLabelText("盘点依据")).toBeDisabled();
 const key=api.write.mock.calls[1]![1]!.operationKey;
 await userEvent.click(screen.getByRole("button",{name:"查询原操作结果"}));
 await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
 expect(api.read).toHaveBeenCalledWith(`/api/production/commands/${key}`);expect(api.write).toHaveBeenCalledTimes(2);
});
it("blocks confirmation when any source row is invalid and retains the evidence", async () => {
 api.write.mockResolvedValue({...result,issues:[{row:2,message:"库存已变化"}]});mount();await upload();
 await userEvent.type(screen.getByLabelText("盘点依据"),"SIM retain");
 expect(screen.getByText(/第2行：库存已变化/)).toBeVisible();expect(screen.getByRole("button",{name:"保存草稿并核对"})).toBeDisabled();
 await userEvent.click(screen.getByRole("button",{name:"取消"}));await userEvent.click(screen.getByRole("button",{name:"继续核对"}));
 expect(screen.getByLabelText("盘点依据")).toHaveValue("SIM retain");expect(api.write).toHaveBeenCalledTimes(1);
});
it("invalidates the previous preview when a replacement file cannot be uploaded", async () => {
 mount();await upload();await userEvent.type(screen.getByLabelText("盘点依据"),"SIM retain");
 await userEvent.upload(screen.getByLabelText("选择导出的库存表"),new File([],"empty.xlsx",{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
 expect(screen.getByRole("button",{name:"保存草稿并核对"})).toBeDisabled();
 expect(screen.queryByRole("table",{name:"库存盘点差异"})).not.toBeInTheDocument();
 expect(screen.getByLabelText("盘点依据")).toHaveValue("SIM retain");expect(api.write).toHaveBeenCalledTimes(1);
});
