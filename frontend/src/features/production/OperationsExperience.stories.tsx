import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { createMemoryRouter, RouterProvider, useSearchParams } from "react-router-dom";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { setSessionCsrfToken } from "../../api/client";
import { Button, Dialog } from "../../design-system";
import { OrderForm } from "./OrderWorkbench";
import { FactoryOrderOverview } from "./FactoryOrderOverview";
import { OrderProgressDialog } from "./OrderProgressDialog";
import { ReceiptPanel } from "./WorkbenchOperations";
import { WarehouseCenter } from "./WarehouseCenter";
import { resetDispatchPlanDemo, resetStocktakeDemo, demoOrder, demoSkus, demoStock, demoReceiptScope, demoReceiptState, fictionalOperationsFetch } from "./OperationsExperience.fixtures";
import { StockDetailWindow } from "./StockDetailWindow";
import { FbaReceiptDetail } from "./FbaReceiptDetail";
import { FbaShipmentPlan } from "./FbaShipmentPlan";
import { InventoryOverviewSheet } from "./inventory-sheet/InventoryOverviewSheet";
import { TransitOpening } from "./TransitOpening";
import { FbaReceipts } from "./FbaReceipts";
import { FbaUnifiedReceipt } from "./FbaUnifiedReceipt";
import receiptStyles from "./BatchReceiptPage.module.css";
import flowStyles from "./ProductionProgressFlow.module.css";
import styles from "./OperationsExperience.module.css";

type Scenario="stocktake"|"inventory-large-style"|"inventory-paged"|"opening-reconciliation"|"fba-import-reference"|"fba-plan"|"fba-plan-long"|"new-order-dialog"|"new-order"|"correct-order"|"demand-change"|"order-cards"|"production-progress"|"receipt"|"warehouse"|"fba"|"fba-import"|"fba-detail"|"fba-detail-complete"|"fba-detail-edge"|"fba-detail-empty"|"fba-detail-dialog"|"fba-detail-overreceived"|"fba-import-business"|"fba-import-quantity"|"fba-import-dates"|"fba-import-unknown";
let mounts=0;let realFetch:typeof fetch;
function FictionalBoundary({children,scenario}:{children:ReactNode;scenario:Scenario}){
 const [ready,setReady]=useState(false);
 useLayoutEffect(()=>{
  if(scenario==="stocktake")resetStocktakeDemo();
  if(scenario.startsWith("fba-plan"))resetDispatchPlanDemo(scenario==="fba-plan-long");
  if(mounts++===0){realFetch=globalThis.fetch;globalThis.fetch=(input,init)=>{const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,window.location.href);return url.pathname.startsWith("/api/")?fictionalOperationsFetch(input,init,scenario):realFetch(input,init);};setSessionCsrfToken("storybook-fictional-only");}
  setReady(true);return()=>{if(--mounts===0){globalThis.fetch=realFetch;setSessionCsrfToken(undefined);}};
 },[scenario]);
 return ready?<AuthzGenerationProvider boundary={{principalId:1,roles:["admin"],siteId:1,siteConfigVersionId:1}} onRevoked={()=>undefined}>{children}</AuthzGenerationProvider>:null;
}
function OperationsPage({scenario}:{scenario:Scenario}){
 const [params,setParams]=useSearchParams();const createRef=useRef<HTMLButtonElement>(null);const [query,setQuery]=useState("");const [closed,setClosed]=useState(false);const [notice,setNotice]=useState("");
 const change=(values:Record<string,string>)=>setParams(old=>{const next=new URLSearchParams(old);Object.entries(values).forEach(([k,v])=>v?next.set(k,v):next.delete(k));return next;});
 const done=()=>setNotice("示例操作已完成，仅更新虚构展示。");
 if(scenario.startsWith("inventory-"))return <InventoryOverviewSheet/>;
 if(scenario==="opening-reconciliation")return params.get("fba_history")==="1"?<FbaReceipts data={demoReceiptState} scope={demoReceiptScope} catalog={demoSkus} canWrite refresh={0} reload={()=>undefined}/>:<TransitOpening rows={[{sku_id:"1001",sku_label:"DEMO-0",units:"10",received_units:"4",remaining_units:"6",snapshot_on:"2026-11-04",source_filename:"虚构期初.csv"}]} reviewHref="/production/warehouses/2?tab=stock&owner=1&fba_view=receipts&fba_history=1"/>;
 if(closed)return <Button onClick={()=>setClosed(false)}>重新打开示例</Button>;
 return <main className={styles.page}><p className={styles.demoNotice}>虚构数据 · Storybook 交互演示</p>{notice&&<p role="status">{notice}</p>}
  {(["new-order","new-order-dialog","correct-order","demand-change"] as Scenario[]).includes(scenario)&&<OrderForm dialog={scenario==="new-order-dialog"} initial={scenario==="new-order"||scenario==="new-order-dialog"?undefined:demoOrder} skus={demoSkus} scopes={demoStock.scopes} blocked={false} onSaved={done} onCancel={()=>setClosed(true)}/>}
  {scenario==="order-cards"&&<FactoryOrderOverview data={{items:[demoOrder,{...demoOrder,id:"102",business_number:"示例订单-同款补单"}],total:2,page:1,page_size:20}} loading={false} catalog={demoSkus} scopes={demoStock.scopes} canWrite query={query} setQuery={setQuery} appliedQuery={query} change={change} filters={null} tools={null} notice="" retry={()=>undefined} saved={done} search={params} blocked={false} onCreate={done} createTrigger={createRef}/>}
  {scenario==="production-progress"&&<OrderProgressDialog order={demoOrder} catalog={demoSkus} returnFocus={null} close={()=>setClosed(true)} saved={done}/>}
  {scenario==="receipt"&&<Dialog open onOpenChange={open=>{if(!open)setClosed(true);}} title="成品入库" presentation="drawer" size="large" contentClassName={`${flowStyles.traceDrawer} ${flowStyles.receiptDrawer}`}><div className={flowStyles.details}><div className={receiptStyles.editor}><ReceiptPanel guided receiptBatch selectBatchOrders order={{...demoOrder,revision:"101:1",lines:demoOrder.lines?.map(line=>({...line,order_id:"101",order_label:demoOrder.business_number,receipt_product_name:line.sku_label,receipt_order_reference:demoOrder.business_number}))}} stock={demoStock} canWrite saved={done} onGuidedClose={()=>setClosed(true)}/></div></div></Dialog>}
  {(scenario==="warehouse"||scenario==="fba"||scenario==="stocktake")&&<WarehouseCenter canWrite refresh={0} reload={()=>undefined} edit={done} createRef={createRef}/>}
  {scenario.startsWith("fba-detail")&&(scenario==="fba-detail-dialog"?<StockDetailWindow open title="验收详情" closeLabel="关闭验收详情" dismissDisabled={false} returnFocus={null} viewKey="fba-receipt-demo" onClose={()=>setClosed(true)}><FbaReceiptDetail warehouse="2" owner="1" shipmentId="201" label="DEMO-FBA-001" refresh={0} references={[{id:"301",reference_number:"DEMO-FBA-001"},{id:"302",reference_number:"DEMO-FBA-002"}]}/></StockDetailWindow>:<FbaReceiptDetail warehouse="2" owner="1" shipmentId="201" label="DEMO-FBA-001" refresh={0} references={[{id:"301",reference_number:"DEMO-FBA-001"},{id:"302",reference_number:"DEMO-FBA-002"}]}/>)}
  {scenario.startsWith("fba-plan")&&<FbaShipmentPlan shipmentId="201" canWrite onGuardChange={()=>undefined}/>}
  {scenario.startsWith("fba-import")&&<FbaUnifiedReceipt data={demoReceiptState} scope={demoReceiptScope} catalog={demoSkus} shipmentId="201" referenceId="301" refresh={0} canWrite saved={done} onReport={()=>undefined} onGuardChange={()=>undefined}/>}
 </main>;
}
function OperationsExperience({scenario}:{scenario:Scenario}){
 const [router]=useState(()=>createMemoryRouter([{path:"/production/warehouses/:directoryId",element:<OperationsPage scenario={scenario}/>},{path:"*",element:<OperationsPage scenario={scenario}/>}],{initialEntries:[scenario.startsWith('inventory-')?'/home?sheet_view=skus':scenario==="stocktake"?"/production/warehouses/1?owner=1&tab=stock":scenario==="fba"?"/production/warehouses/2?tab=transit":scenario==="warehouse"?"/production/warehouses/1":scenario==="demand-change"?"/production/orders/101?edit=1&mode=demand-changes":"/production/orders/101?edit=1"]}));
 return <FictionalBoundary scenario={scenario}><RouterProvider router={router}/></FictionalBoundary>;
}
const meta={title:"Pages/Operations experience",component:OperationsExperience,parameters:{layout:"fullscreen"},args:{scenario:"correct-order"}} satisfies Meta<typeof OperationsExperience>;
export default meta;type Story=StoryObj<typeof meta>;
export const CorrectOrder:Story={};
export const StocktakeSelect:Story={args:{scenario:"stocktake"},play:async({canvasElement})=>{
 const body=within(canvasElement.ownerDocument.body);
 await userEvent.click(await body.findByRole("button",{name:/DEMO-1200 黑色 S 库存明细 SKU 1001/}));
 await userEvent.click(body.getByRole("link",{name:"盘点此规格"}));
 const dialog=await body.findByRole("dialog",{name:"登记盘点"});
 await userEvent.click(within(dialog).getByRole("button",{name:"增加商品"}));
 await userEvent.click(within(dialog).getByRole("combobox",{name:"盘点商品2"}));
 await userEvent.type(body.getByRole("searchbox",{name:"搜索盘点商品2"}),"DEMO-1200");
 await expect(body.getByRole("option",{name:"DEMO-1200 · 白色 / M"})).toBeVisible();
}};
export const NewOrder:Story={args:{scenario:"new-order"}};
export const DemandChange:Story={args:{scenario:"demand-change"},play:async({canvasElement})=>{const canvas=within(canvasElement);await userEvent.selectOptions(await canvas.findByRole("combobox",{name:"修改类型"}),"demand-changes");}};
export const OrderFollowup:Story={args:{scenario:"order-cards"}};
export const ProductionProgress:Story={args:{scenario:"production-progress"}};
export const ProductionProgressStatusSelect:Story={args:{scenario:"production-progress"},play:async({canvasElement})=>{
 const body=within(canvasElement.ownerDocument.body);
 await userEvent.click(await body.findByRole("combobox",{name:"DEMO-0 生产状态"}));
}};
export const ProductionProgressBulk:Story={args:{scenario:"production-progress"},play:async({canvasElement})=>{
 const body=within(canvasElement.ownerDocument.body);
 await userEvent.click(await body.findByText("批量填写",{selector:"summary",exact:false}));
 await userEvent.type(body.getByLabelText("给已选规格填写同一数量"),"10");
 await userEvent.click(body.getByRole("button",{name:"填入已选"}));
 await expect(body.getByLabelText("DEMO-0 本次新增完成数量")).toHaveValue("10");
}};
export const ProductionProgressCorrection:Story={args:{scenario:"production-progress"},play:async({canvasElement})=>{
 const body=within(canvasElement.ownerDocument.body);
 await userEvent.click(await body.findByRole("button",{name:"更正累计"}));
 const amount=body.getByLabelText("DEMO-0 累计实际生产数量");await userEvent.clear(amount);await userEvent.type(amount,"50");
 await expect(body.getByLabelText("本次备注 / 更正原因")).toBeVisible();
}};
export const FinishedGoodsReceipt:Story={args:{scenario:"receipt"}};
export const WarehouseCenterLayout:Story={args:{scenario:"warehouse"}};
export const FbaInboundFollowup:Story={args:{scenario:"fba"}};
export const FbaImportPreview:Story={args:{scenario:"fba-import"},play:async({canvasElement})=>{
 const body=within(canvasElement.ownerDocument.body);await userEvent.upload(await body.findByLabelText("FBA收货表"),new File(["Storybook虚构收货资料"],"示例收货.csv",{type:"text/csv"}));
 await userEvent.click(body.getByRole("button",{name:"导入收货表"}));await expect(await body.findByText("需核对重复或手工接收")).toBeVisible();
}};
export const FbaImportAlreadyProcessed:Story={args:{scenario:"fba-import"},play:async({canvasElement})=>{
 const body=within(canvasElement.ownerDocument.body);await userEvent.upload(await body.findByLabelText("FBA收货表"),new File(["Storybook虚构已处理资料"],"已处理示例.csv",{type:"text/csv"}));
 await userEvent.click(body.getByRole("button",{name:"导入收货表"}));await expect(await body.findByText("本货件的这些收货明细已处理，无需重复入库。")).toBeVisible();
}};

export const OrderFollowupCompact:Story={args:{scenario:"order-cards"},play:async({canvasElement})=>{const canvas=within(canvasElement);await userEvent.click(await canvas.findByRole("button",{name:"全部缩小"}));await expect(canvas.getByRole("button",{name:"全部展开"})).toBeVisible();}};
export const FinishedGoodsReview:Story={args:{scenario:"receipt"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"填入待入库数"}));await userEvent.click(body.getByRole("button",{name:"核对并确认"}));await expect(await body.findByRole("button",{name:"确认本次入库"})).toBeVisible();}};
export const FbaBySourceOrders:Story={args:{scenario:"fba"},play:async({canvasElement})=>{const canvas=within(canvasElement);await userEvent.click(await canvas.findByRole("button",{name:"按来源订单"}));await expect(await canvas.findByRole("link",{name:demoOrder.business_number})).toBeVisible();await expect(canvas.getByText("80",{exact:true})).toBeVisible();}};
export const FbaChooseReference:Story={args:{scenario:"fba"},play:async({canvasElement})=>{
 const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("combobox",{name:"示例出货-多货件 接收货件"}));
 await userEvent.type(body.getByRole("searchbox",{name:"搜索示例出货-多货件 接收货件"}),"003");await userEvent.click(body.getByRole("option",{name:"DEMO-FBA-003"}));
 await expect(body.getByRole("combobox",{name:"示例出货-多货件 接收货件"})).toHaveTextContent("DEMO-FBA-003");
}};

export const NewOrderFilled:Story={args:{scenario:"new-order"},play:async({canvasElement})=>{
 const canvas=within(canvasElement),body=within(canvasElement.ownerDocument.body);
 await canvas.findByRole("option",{name:"示例制衣厂"});
 await userEvent.selectOptions(await canvas.findByRole("combobox",{name:"生产工厂（一单一家）"}),"11");
 await userEvent.selectOptions(canvas.getByRole("combobox",{name:"生产完成后入库仓库"}),"1:1");
 await userEvent.click(canvas.getByRole("combobox",{name:"产品1"}));await userEvent.type(body.getByRole("searchbox",{name:"搜索产品1"}),"1200 黑色 S");await userEvent.click(body.getByRole("option",{name:"DEMO-1200 · 黑色 / S"}));
 await userEvent.type(canvas.getByRole("textbox",{name:"产品1下单数量"}),"80");
 await userEvent.click(canvas.getByRole("button",{name:"增加产品"}));
 await userEvent.click(canvas.getByRole("combobox",{name:"产品2"}));await userEvent.type(body.getByRole("searchbox",{name:"搜索产品2"}),"1200 白色 M");await userEvent.click(body.getByRole("option",{name:"DEMO-1200 · 白色 / M"}));
 await userEvent.type(canvas.getByRole("textbox",{name:"产品2下单数量"}),"40");await expect(canvas.getByText("120 件",{exact:true})).toBeVisible();
}};

export const NewOrderDialog:Story={args:{scenario:"new-order-dialog"}};

export const FbaReceiptMatrix:Story={args:{scenario:"fba-detail"}};
export const FbaReceiptSkuRecords:Story={args:{scenario:"fba-detail"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"查看DEMO-4验收明细"}));await expect(await body.findByRole("table",{name:"SKU分批接收记录"})).toBeVisible();}};
export const FbaReceiptUnknownAllocation:Story={args:{scenario:"fba-detail"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("combobox",{name:"FBA货件"}));await userEvent.click(await body.findByRole("option",{name:"DEMO-FBA-002"}));await expect(await body.findByText("各货件发运数量尚未分配，已收按明确接收记录显示。")).toBeVisible();}};

export const FbaReceiptCompleted:Story={args:{scenario:"fba-detail-complete"}};
export const FbaReceiptUnknownAndAbsent:Story={args:{scenario:"fba-detail-edge"}};
export const FbaReceiptEmpty:Story={args:{scenario:"fba-detail-empty"}};
export const FbaReceiptReceivedMetric:Story={args:{scenario:"fba-detail"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"已收"}));}};
export const FbaReceiptDateFilter:Story={...FbaReceiptSkuRecords,play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"查看DEMO-4验收明细"}));await userEvent.type(await body.findByLabelText("接收起始日"),"2026-12-10");}};
const importDemo=async(canvasElement:HTMLElement)=>{const body=within(canvasElement.ownerDocument.body);await userEvent.upload(await body.findByLabelText("FBA收货表"),new File(["虚构变动报告"],"虚构报告.csv",{type:"text/csv"}));await userEvent.click(body.getByRole("button",{name:"导入收货表"}));};
export const FbaImportBusinessMatch:Story={args:{scenario:"fba-import-business"},play:async({canvasElement})=>{await importDemo(canvasElement);}};
export const FbaImportQuantityConflict:Story={args:{scenario:"fba-import-quantity"},play:async({canvasElement})=>{await importDemo(canvasElement);const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"填入收货表"}));}};
export const FbaImportDateOverlap:Story={args:{scenario:"fba-import-dates"},play:async({canvasElement})=>{await importDemo(canvasElement);}};
export const FbaImportAssociationReview:Story={args:{scenario:"fba-import-business"},play:async({canvasElement})=>{await importDemo(canvasElement);const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"填入收货表"}));await userEvent.selectOptions(await body.findByLabelText("第2行接收关系"),"SAME");await userEvent.click(body.getByRole("button",{name:"核对收货 30 件"}));await expect(await body.findByRole("button",{name:"确认关联 30 件"})).toBeVisible();}};

export const FbaImportUnknownResultRecovery:Story={args:{scenario:"fba-import-unknown"},play:async({canvasElement})=>{await importDemo(canvasElement);const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"填入收货表"}));await userEvent.selectOptions(await body.findByLabelText("第2行接收关系"),"SAME");await userEvent.click(body.getByRole("button",{name:"核对收货 30 件"}));await userEvent.click(await body.findByRole("button",{name:"查询原操作结果"}));await expect(await body.findByRole("button",{name:"确认关联 30 件"})).toBeVisible();}};
export const FbaImportSelectedRows:Story={args:{scenario:"fba-import-dates"},play:async({canvasElement})=>{await importDemo(canvasElement);const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"填入收货表"}));await userEvent.click(await body.findByRole("checkbox",{name:"选择DEMO-0第3行"}));}};

export const FbaReceiptNativeDialogSelect:Story={args:{scenario:"fba-detail-dialog"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("combobox",{name:"FBA货件"}));await userEvent.click(await body.findByRole("option",{name:"DEMO-FBA-002"}));await expect(await body.findByText("各货件发运数量尚未分配，已收按明确接收记录显示。")).toBeVisible();}};

export const FbaReceiptPendingAndOverreceived:Story={args:{scenario:"fba-detail-overreceived"},play:async({canvasElement})=>{const canvas=within(canvasElement);const table=await canvas.findByRole("table",{name:"款色尺码验收进度"});await expect(within(table).getAllByText(/超收 2/)[0]!).toBeVisible();}};

export const FbaShipmentOutboundPlan:Story={args:{scenario:"fba-plan"}};
export const FbaShipmentOutboundLong:Story={args:{scenario:"fba-plan-long"},play:async({canvasElement})=>{await within(canvasElement).findByRole("table",{name:"FBA货件发运分配"});await canvasElement.ownerDocument.fonts.ready;await canvasElement.ownerDocument.fonts.load('600 14px "Noto Sans SC Variable"',canvasElement.textContent||"商品 DEMO");}};

export const FbaReceiptPerReference:Story={args:{scenario:"fba-import-reference"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"填入待入库数"}));const input=body.getByRole("textbox",{name:"DEMO-0第1行本次收货"});await expect(input).toHaveValue("20");await userEvent.clear(input);await userEvent.type(input,"25");await expect(body.getByText("超本票 5 件")).toBeVisible();await expect(body.getByRole("button",{name:"核对收货 25 件"})).toBeEnabled();}};

export const InventorySheetFirstPage:Story={args:{scenario:"inventory-paged"}};
export const InventorySheetSecondPage:Story={args:{scenario:"inventory-paged"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"下一页"}));await expect(await body.findByRole("button",{name:"展开款号DEMO-1020"})).toBeVisible();}};
export const InventorySheetAllTotals:Story={args:{scenario:"inventory-paged"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"查看全部合计"}));await expect(await body.findByText("全部合计")).toBeVisible();}};
export const OpeningTransitReconciliation:Story={args:{scenario:"opening-reconciliation"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("link",{name:"核对历史接收"}));await expect(await body.findByRole("heading",{name:"核对历史在途接收"})).toBeVisible();await expect(body.getByLabelText("FBA收货表")).toBeVisible();}};

export const InventorySheetLargeStyle:Story={args:{scenario:"inventory-large-style"},play:async({canvasElement})=>{const body=within(canvasElement.ownerDocument.body);await userEvent.click(await body.findByRole("button",{name:"展开款号DEMO-1000"}));await expect(await body.findByText("· 部分SKU")).toBeVisible();await userEvent.click(body.getByRole("button",{name:"全屏查看"}));await userEvent.click(body.getByRole("button",{name:"下一页"}));await expect(await body.findByLabelText("第 2 / 12 页")).toBeVisible();}};
