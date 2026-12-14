import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { ApiRequestError } from "../../api/client";
import { FbaReceiptTracking, type TrackingDetail } from "./FbaReceiptTracking";
import type { FbaScope } from "./fbaTypes";

const api=vi.hoisted(()=>({read:vi.fn(),write:vi.fn()}));
vi.mock("../../api/client",async original=>({...await original<typeof import("../../api/client")>(),requestApi:api.read,writeApi:api.write}));
let scope:FbaScope;
let sequence=800;
let detail:TrackingDetail;
beforeEach(()=>{
  scope={id:String(++sequence),warehouse_id:"2",owner_id:"1",revision:"3"} as FbaScope;
  detail={tracking:{id:"11",scope_id:scope.id,revision:"2",reference_number:"SIM-HISTORY-A",confirmed_received_units:"0",pending_review_units:"5",sku_count:"1"},scope_revision:"3",page:1,page_size:50,total:1,inventory_delta:"0",proof_stale:false,
    sku_totals:[{sku_id:"1001",seller_sku:"SIM-BLACK-L",report_period_units:"5",confirmed_received_units:"0",pending_review_units:"5"}],
    items:[{id:"12",sku_id:"1001",seller_sku:"SIM-BLACK-L",business_date:"2026-11-05",quality:"QUALIFIED",units:"5",processed_units:"0",confirmed_units:"0",source_kind:"REPORT",batch_id:"7",source_row:"2",evidence:"SIM original",balance_revision:"4",candidate_count:"0",reversed_by:null,reversal_of:null,proof_stale:false,
      coverage_candidates:[{id:"24",revision:"2",business_date:"2026-11-21",reason:"SIM verified stocktake"}],same_candidates:[],event_candidates:[]}]};
  api.read.mockReset();api.write.mockReset();api.read.mockImplementation((path:string)=>Promise.resolve(path.includes("tracking_id=")?detail:{items:[detail.tracking]}));
  api.write.mockImplementation(()=>Promise.resolve({...detail,tracking:{...detail.tracking,revision:"3"}}));
});
function show(canWrite=true){
  render(<AuthzGenerationProvider boundary={{principalId:1,roles:[canWrite?"data_manager":"viewer"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><MemoryRouter><FbaReceiptTracking scope={scope} catalog={[{sku_id:"1001",code:"SIM-BLACK-L",label:"SIM-BLACK-L",status:"active",style_id:"2001",catalog_version:"SIM"}]} batches={[]} canWrite={canWrite} refresh={0} saved={()=>undefined}/></MemoryRouter></AuthzGenerationProvider>);
}
async function select(){await userEvent.click(await screen.findByRole("button",{name:/SIM-HISTORY-A/}));await screen.findByRole("table",{name:"历史货件收货记录"});}
it("reads tracked shipments without guessing dispatch or adding stock",async()=>{
  show();await select();expect(screen.getByText("待补发运依据")).toBeVisible();expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();expect(api.write).not.toHaveBeenCalled();
});
it("edits partial quantity and requires a specific stocktake and inclusion confirmation",async()=>{
  show();await select();await userEvent.click(screen.getByRole("button",{name:"核对记录"}));
  const form=screen.getByRole("region",{name:"核对历史收货记录"});
  const amount=within(form).getByLabelText("本次处理数量");await userEvent.clear(amount);await userEvent.type(amount,"3");
  await userEvent.click(within(form).getByRole("combobox",{name:"实际盘点依据"}));await userEvent.click(await screen.findByRole("option",{name:/SIM verified stocktake/}));
  await userEvent.type(within(form).getByLabelText("处理依据"),"SIM quantity already in stocktake");
  const confirm=within(form).getByRole("button",{name:"确认所选数量，库存不变"});expect(confirm).toBeDisabled();
  await userEvent.click(within(form).getByRole("checkbox",{name:"已核实本次数量包含在所选盘点中"}));await userEvent.click(confirm);
  await waitFor(()=>expect(api.write).toHaveBeenCalledTimes(1));
  expect(api.write.mock.calls[0]?.[0]).toBe("/api/production/fba/commands/receipt-track-review");
  expect(api.write.mock.calls[0]?.[1]).toMatchObject({body:{units:"3",basis_document_id:"24",expected_basis_revision:"2",expected_scope_revision:"3",expected_balance_revision:"4",mode:"COVERED",included_confirmed:true}});
});
it("saves negative raw evidence as pending instead of netting it into stock",async()=>{
  show();await select();await userEvent.click(screen.getByRole("button",{name:"登记收货记录"}));
  await userEvent.click(screen.getByRole("combobox",{name:"商品规格"}));await userEvent.click(await screen.findByRole("option",{name:"SIM-BLACK-L"}));
  await userEvent.type(screen.getByLabelText("报告或实际记录数量"),"-1");await userEvent.type(screen.getByLabelText("记录依据"),"SIM correction needs original");await userEvent.click(screen.getByRole("button",{name:"保存待核记录"}));
  await waitFor(()=>expect(api.write).toHaveBeenCalledTimes(1));expect(api.write.mock.calls[0]?.[0]).toBe("/api/production/fba/commands/receipt-track-record");expect(api.write.mock.calls[0]?.[1]).toMatchObject({body:{units:"-1"}});
});
it("locks writes after unknown network result and queries the original operation",async()=>{
  api.write.mockRejectedValueOnce(new Error("SIM disconnected after request"));show();await select();await userEvent.click(screen.getByRole("button",{name:"登记收货记录"}));
  await userEvent.click(screen.getByRole("combobox",{name:"商品规格"}));await userEvent.click(await screen.findByRole("option",{name:"SIM-BLACK-L"}));await userEvent.type(screen.getByLabelText("报告或实际记录数量"),"2");await userEvent.type(screen.getByLabelText("记录依据"),"SIM evidence");await userEvent.click(screen.getByRole("button",{name:"保存待核记录"}));
  await screen.findByText("保存结果待核实，已锁定当前输入");expect(screen.getByLabelText("报告或实际记录数量")).toBeDisabled();
  api.read.mockImplementation((path:string)=>Promise.resolve(path.includes("/commands/")?detail:path.includes("tracking_id=")?detail:{items:[detail.tracking]}));
  await userEvent.click(screen.getByRole("button",{name:"查询原操作结果"}));await waitFor(()=>expect(api.read.mock.calls.some(([path])=>String(path).includes("/api/production/commands/"))).toBe(true));expect(api.write).toHaveBeenCalledTimes(1);
});
it("preserves manual values after a stale preview and asks for coverage confirmation again",async()=>{
  api.write.mockRejectedValueOnce(new ApiRequestError(409,"tracking_stock_changed","SIM stock revision changed"));show();await select();await userEvent.click(screen.getByRole("button",{name:"核对记录"}));
  await userEvent.click(screen.getByRole("combobox",{name:"实际盘点依据"}));await userEvent.click(await screen.findByRole("option",{name:/SIM verified stocktake/}));await userEvent.click(screen.getByRole("checkbox",{name:"已核实本次数量包含在所选盘点中"}));await userEvent.type(screen.getByLabelText("处理依据"),"SIM preserve this explanation");await userEvent.click(screen.getByRole("button",{name:"确认所选数量，库存不变"}));
  await waitFor(()=>expect(screen.getByRole("checkbox",{name:"已核实本次数量包含在所选盘点中"})).not.toBeChecked());expect(screen.getByLabelText("处理依据")).toHaveValue("SIM preserve this explanation");expect(screen.getByLabelText("本次处理数量")).toHaveValue("5");
});
it("viewer can read historical evidence but has no registration or review action",async()=>{
  show(false);await select();expect(screen.queryByRole("button",{name:"登记收货记录"})).not.toBeInTheDocument();expect(screen.queryByRole("button",{name:"核对记录"})).not.toBeInTheDocument();expect(api.write).not.toHaveBeenCalled();
});
it("can discard a selected file before upload and return without writing",async()=>{
  show();await select();await userEvent.click(screen.getByRole("button",{name:"导入收货表"}));
  await userEvent.type(screen.getByLabelText("导入依据"),"SIM not yet uploaded");
  await userEvent.upload(screen.getByLabelText("新收货表原件"),new File(["SIM only"],"SIM-unused.csv",{type:"text/csv"}));
  expect(screen.getByRole("button",{name:"核对记录"})).toBeDisabled();
  await userEvent.click(screen.getByRole("button",{name:"取消填写"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"全部历史货件"})).toBeEnabled());
  expect(screen.queryByLabelText("新收货表原件")).not.toBeInTheDocument();expect(api.write).not.toHaveBeenCalled();
});
