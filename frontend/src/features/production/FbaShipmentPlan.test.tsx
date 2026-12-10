import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { ApiRequestError } from "../../api/client";
import { FbaShipmentPlan } from "./FbaShipmentPlan";
const api=vi.hoisted(()=>({read:vi.fn(),write:vi.fn()}));
vi.mock("../../api/client",async original=>({...await original<typeof import("../../api/client")>(),requestApi:api.read,writeApi:api.write}));
const fixture={shipment_id:"7",shipment_revision:"3",scope_id:"8",references:[{id:"11",reference_number:"FBA-SIM-11",revision:"2"}],bindings:[{id:"21",sku_id:"1001",sku_label:"SIM Black S",carton_id:"SIM-CARTON-1",order_number:"SIM-ORDER-1",units:"80",assigned_units:"30"}],lines:[{reference_id:"11",binding_id:"21",units:"20"}],transport:{carrier:"SIM carrier",tracking_number:"FBA-SIM-FILLED"}};
let value=structuredClone(fixture);const guard=vi.fn();
beforeEach(()=>{value=structuredClone(fixture);api.read.mockReset();api.write.mockReset();guard.mockReset();api.read.mockImplementation(()=>Promise.resolve(value));api.write.mockImplementation(()=>Promise.resolve(value));});
afterEach(cleanup);
function mount(canWrite=true){return render(<MemoryRouter><AuthzGenerationProvider boundary={{principalId:1,roles:[canWrite?"admin":"viewer"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><FbaShipmentPlan shipmentId="7" canWrite={canWrite} onGuardChange={guard}/></AuthzGenerationProvider></MemoryRouter>);}
it("reuses an entered tracking number only after an explicit choice and saves identity separately",async()=>{
 value.references=[];value.lines=[];mount();const input=await screen.findByRole("textbox",{name:"FBA货件号"});expect(input).toHaveValue("");expect(api.write).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole("button",{name:"使用已填号码"}));expect(input).toHaveValue("FBA-SIM-FILLED");expect(api.write).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole("button",{name:"保存货件号"}));await waitFor(()=>expect(api.write).toHaveBeenCalledTimes(1));
 expect(api.write.mock.calls[0]).toMatchObject(["/api/production/fba/commands/references",{body:{reference_id:"FBA-SIM-FILLED",shipment_id:"7",scope_id:"8",expected_shipment_revision:"3",response_projection:"dispatch-plan"}}]);
});
it("prefills only remaining source capacity, preserves manual edits and submits the observed revisions",async()=>{
 mount();await screen.findByRole("table",{name:"FBA货件发运分配"});await userEvent.click(screen.getByRole("button",{name:"填入可分配数量"}));
 const input=screen.getByRole("textbox",{name:"SIM Black S 来源21 本票发运"});expect(input).toHaveValue("70");await userEvent.clear(input);await userEvent.type(input,"7");await userEvent.type(screen.getByRole("textbox",{name:"核对依据"}),"SIM 装箱单");
 await userEvent.click(screen.getByRole("button",{name:"保存发运分配"}));await waitFor(()=>expect(api.write).toHaveBeenCalledTimes(1));
 expect(api.write.mock.calls[0]).toMatchObject(["/api/production/fba/commands/dispatch-plan",{body:{expected_revision:"2",expected_shipment_revision:"3",reference_link_id:"11",lines:[{binding_id:"21",units:"7"}]}}]);
});
it("keeps edited quantities after a conflict and never retries with a new write automatically",async()=>{
 api.write.mockRejectedValue(new ApiRequestError(409,"revision_conflict","资料已更新"));mount();await screen.findByRole("table");await userEvent.click(screen.getByRole("button",{name:"填入可分配数量"}));await userEvent.type(screen.getByRole("textbox",{name:"核对依据"}),"SIM manifest");await userEvent.click(screen.getByRole("button",{name:"保存发运分配"}));
 expect(await screen.findByText("资料已更新")).toBeVisible();expect(screen.getByRole("textbox",{name:"SIM Black S 来源21 本票发运"})).toHaveValue("70");expect(api.write).toHaveBeenCalledTimes(1);expect(guard).toHaveBeenCalledWith(expect.objectContaining({dirty:true}));
});
it("keeps viewer quantities read only and offers no reference or allocation write",async()=>{
 mount(false);await screen.findByRole("table");expect(screen.getByRole("textbox",{name:"SIM Black S 来源21 本票发运"})).toBeDisabled();expect(screen.queryByRole("button",{name:"保存发运分配"})).not.toBeInTheDocument();expect(screen.queryByRole("button",{name:"保存货件号"})).not.toBeInTheDocument();
});

it("offers the existing source verification before entering a number when bindings are missing",async()=>{
 value.bindings=[];const onReviewSources=vi.fn();
 render(<MemoryRouter><AuthzGenerationProvider boundary={{principalId:1,roles:["admin"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><FbaShipmentPlan shipmentId="7" canWrite onGuardChange={guard} onReviewSources={onReviewSources}/></AuthzGenerationProvider></MemoryRouter>);
 await userEvent.click(await screen.findByRole("button",{name:"核对商品来源"}));expect(onReviewSources).toHaveBeenCalledTimes(1);
 expect(screen.queryByRole("textbox",{name:"FBA货件号"})).not.toBeInTheDocument();expect(api.write).not.toHaveBeenCalled();
});
