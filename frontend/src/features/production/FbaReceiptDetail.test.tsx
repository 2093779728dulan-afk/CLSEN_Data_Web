import { render,screen,waitFor,within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach,it,expect,vi } from "vitest";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { FbaReceiptDetail } from "./FbaReceiptDetail";
const api=vi.hoisted(()=>({read:vi.fn<(path:string)=>Promise<unknown>>()}));
vi.mock("../../api/client",async original=>({...await original<typeof import("../../api/client")>(),requestApi:api.read}));
const rows=[{sku_id:"11",style_id:"1",sku_label:"SIM-BLACK-M",style_code:"SIM",standard_color:"黑色",standard_size:"M",code:"SIM-BLACK-M",shipped_units:"20",received_units:"10",pending_units:"10",settled_units:"0"},{sku_id:"12",style_id:"1",sku_label:"SIM-BLACK-L",style_code:"SIM",standard_color:"黑色",standard_size:"L",shipped_units:"5",received_units:"0",pending_units:"5",settled_units:"0"}];
const matrix={items:rows,summary:{shipped_units:"25",received_units:"10",pending_units:"15",settled_units:"0",sku_count:"2"},scope_revision:"1",page:1,total:1,page_size:20,reference_allocation_unknown:false};
beforeEach(()=>{api.read.mockReset();api.read.mockImplementation(path=>Promise.resolve(path.includes("view=sku-events")?{items:[{id:"1",batch_id:"1",business_date:"2026-12-09",source_kind:"MANUAL",units:"10",quality:"QUALIFIED",reference_number:"SIM-FBA",evidence:"SIM physical receipt",report_links:[{batch_id:"2",source_row:"3",units:"10",filename:"SIM overlap.csv"}]}],period_units:"10",page:1,total:1,page_size:50}:matrix));});
function mount(onReceive?:()=>void){render(<MemoryRouter><AuthzGenerationProvider boundary={{principalId:1,roles:["admin"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}><FbaReceiptDetail warehouse="3" owner="1" shipmentId="4" label="SIM-FBA" refresh={0} onReceive={onReceive}/></AuthzGenerationProvider></MemoryRouter>);}
it("shows pending SKUs and switches metrics without loading stock or rereading",async()=>{
 mount();const table=await screen.findByRole("table",{name:"款色尺码验收进度"});expect(table).toHaveTextContent("15");expect(screen.getByRole("button",{name:"查看SIM-BLACK-L验收明细"})).toHaveTextContent("5");
 await userEvent.click(screen.getByRole("button",{name:"已收"}));expect(screen.getByRole("button",{name:"查看SIM-BLACK-L验收明细"})).toHaveTextContent("0");expect(api.read).toHaveBeenCalledTimes(1);expect(api.read.mock.calls[0]![0]).toContain("projection=receipt-detail");
});
it("loads one selected SKU history and treats reports as evidence rather than another receipt",async()=>{
 mount();await userEvent.click(await screen.findByRole("button",{name:"查看SIM-BLACK-M验收明细"}));const records=await screen.findByRole("table",{name:"SKU分批接收记录"});expect(within(records).getAllByRole("row")).toHaveLength(2);expect(records).toHaveTextContent("+10");expect(records).toHaveTextContent("关联 10 件");expect(api.read.mock.calls.at(-1)![0]).toContain("sku_id=11");
 await userEvent.type(screen.getByLabelText("接收起始日"),"2026-12-09");await waitFor(()=>expect(api.read.mock.calls.at(-1)![0]).toContain("from_on=2026-12-09"));expect(api.read.mock.calls.filter(([path])=>!path.includes("view=sku-events"))).toHaveLength(1);
 expect(screen.queryByRole("button",{name:"登记收货"})).not.toBeInTheDocument();
});
it("distinguishes unknown attribution from zero and does not invent a progress percentage",async()=>{
 api.read.mockResolvedValue({...matrix,summary:{...matrix.summary,shipped_units:null,pending_units:null},items:rows.map(row=>({...row,shipped_units:null,pending_units:null})),reference_allocation_unknown:true});mount();await screen.findByRole("table",{name:"款色尺码验收进度"});expect(screen.getAllByText("待核").length).toBeGreaterThan(1);expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
});
it("keeps source boundaries while searching and retries a failed detail read",async()=>{
 api.read.mockRejectedValueOnce(new Error("SIM unavailable"));mount();await screen.findByText("SIM unavailable");await userEvent.click(screen.getByRole("button",{name:"重试"}));await screen.findByRole("table",{name:"款色尺码验收进度"});await userEvent.type(screen.getByRole("searchbox",{name:"查找SKU"}),"黑色");await waitFor(()=>expect(decodeURIComponent(api.read.mock.calls.at(-1)![0])).toContain("q=黑色"));expect(api.read.mock.calls.at(-1)![0]).toContain("shipment_id=4");expect(api.read.mock.calls.at(-1)![0]).toContain("owner_id=1");
});
it("keeps pending and overreceived quantities separate in row and collapsed style totals",async()=>{
 const mixed=[{...rows[0]!,received_units:"22",pending_units:"-2"},rows[1]!,{...rows[0]!,sku_id:"13",sku_label:"SIM-WHITE-M",standard_color:"白色",pending_units:"5"}];
 api.read.mockResolvedValue({...matrix,items:mixed});mount();
 const table=await screen.findByRole("table",{name:"款色尺码验收进度"});
 const black=within(table).getByRole("row",{name:/黑色/});
 expect(within(black).getAllByRole("cell").at(-1)).toHaveTextContent("5 · 超收 2");
 await userEvent.click(screen.getByRole("button",{name:"收起SIM"}));
 const total=within(table).getByRole("row",{name:/2种颜色/});
 expect(within(total).getAllByRole("cell")[1]).toHaveTextContent("5 · 超收 2");
 expect(within(total).getAllByRole("cell").at(-1)).toHaveTextContent("10 · 超收 2");
 expect(api.read).toHaveBeenCalledTimes(1);
});
