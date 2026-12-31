import type { Document, Sku } from "./types";
import type { DirectoryRecord } from "./directoryTypes";
import type { WorkbenchStock } from "./WorkbenchFields";
import type { FbaBatch, FbaScope, FbaState } from "./fbaTypes";

// Every identity, order, warehouse and quantity is fictional and confined to Storybook.
export const demoSkus: Sku[] = Array.from({length:60},(_,i)=>({sku_id:String(1001+i),style_id:String(200+Math.floor(i/6)),style_code:`DEMO-${1200+Math.floor(i/6)}`,standard_color:i%2?"白色":"黑色",standard_size:["S","M","L"][i%3],code:`DEMO-${i}`,label:`DEMO-${1200+Math.floor(i/6)} · ${i%2?"白色":"黑色"} / ${["S","M","L"][i%3]}`,status:"active",catalog_version:"STORYBOOK_ONLY"}));
export const demoOrder: Document = {id:"101",revision:"1",system_number:"DEMO-PO-101",business_number:"示例订单-分批生产",status:"CONFIRMED",business_date:"2026-12-09",factory_id:"11",factory_name:"示例制衣厂",receipt_warehouse_id:"1",receipt_owner_id:"1",expected_units:"160",received_units:"30",actual_units:"0",notes:"",production_completion_state:"OPEN",lines:demoSkus.slice(0,3).map((s,i)=>({id:String(501+i),sku_id:s.sku_id,sku_label:s.label,expected_units:i===0?"80":"40",planned_production_units:i===0?"90":"40",produced_units:i===0?"60":i===1?"20":null,received_units:i===0?"30":"0",production_status:i===0?"车缝":"待生产",actual_units:"0",difference_units:i===0?"80":"40"}))};
export const demoStock: WorkbenchStock = {writes_enabled:true,scopes:[{warehouse_id:"1",owner_id:"1",warehouse_name:"示例成品仓",owner_name:"示例货主",warehouse_type:"OWN",warehouse_status:"ACTIVE"}],items:[]};
export const demoWarehouse: DirectoryRecord = {id:"1",name:"示例成品仓",status:"ACTIVE",revision:"1",type:"OWN",country:"中国",region:"广东",address:"",operator:"",contact:"",phone:"",timezone:"Asia/Shanghai",seller_account:"",marketplace:"",inventory_state:"READY",scopes:demoStock.scopes};
export const demoFba: DirectoryRecord = {...demoWarehouse,id:"2",name:"示例FBA仓",type:"FBA",country:"美国",inventory_state:"FBA_READY",scopes:[{...demoStock.scopes[0]!,warehouse_id:"2",warehouse_name:"示例FBA仓",warehouse_type:"FBA"}]};
export const demoReceiptScope:FbaScope={id:"1",warehouse_id:"2",owner_id:"1",seller_account:"DEMO",marketplace:"amazon_us",report_source_scope_id:"1",store_evidence:"虚构体验",cutoff_on:"2026-11-30",opening_basis:"虚构期初",revision:"1",catalog_version:"STORYBOOK_ONLY",simulated:true};
const demoReceiptBinding={id:"801",sku_id:"1001",source_line_id:"501",allocation_id:null,carton_id:"",units:"80",received_units:"30",shipment_id:"201"};
export const demoReceiptState:FbaState={enabled:true,initialized:true,scopes:[demoReceiptScope],identities:[{scope_id:"1",sku_id:"1001",style_id:"200",seller_sku:"DEMO-0",asin:"B000SIM000",fnsku:"X000SIM000",tracked:true,sellable:"30",unsellable:"0",pending_units:"0",unassessed_units:"0",catalog_version:"STORYBOOK_ONLY",evidence:"虚构身份"}],references:[{id:"301",scope_id:"1",reference_id:"DEMO-FBA-001",shipment_id:"201",shipment_revision:"1",evidence:"虚构货件"}],batches:[],events:[{id:"901",scope_id:"1",sku_id:"1001",event_key:"DEMO-MANUAL-30",units:"30",occurred_local:"2026-12-09 09:00",fulfillment_center:"",correction_of:null,evidence:"虚构手工接收",source_kind:"MANUAL",shipment_id:"201"}],actions:[],history:[],stock:{items:[]},platform_observation_state:"UNREGISTERED"};
const demoReceiptReport:FbaBatch={id:"701",scope_id:"1",filename:"示例收货.csv",digest:"0".repeat(64),revision:"1",status:"DRAFT",source_kind:"REPORT",decisions:[],resolved:[],issues:[],history:[],rows:[{source_row:2,quantity:"50",fingerprint:"DEMO-RECEIPT",occurred_at:"2026-12-09T10:00:00-08:00",business_date:"2026-12-09",raw:{"Reference ID":"DEMO-FBA-001","Event Type":"Receipts",MSKU:"DEMO-0","Date and Time":"2026-12-09T10:00:00-08:00"},identity:{sku_id:"1001",tracked:true},bindings:[demoReceiptBinding],same_file_candidates:[],existing_candidates:[],receipt_candidates:[{id:"901",shipment_id:"201",units:"30",uncovered_units:"30",business_date:"2026-12-09",evidence:"虚构手工接收",quality:"QUALIFIED",source_kind:"MANUAL"}]}]};

let receiptDraft:unknown;
const simulatedUnknownKeys=new Set<string>();
let draftLines: {sku_id:string;units:string;quality:string}[] = [];
let stocktakeDraft: {id:string;revision:string;status:string;lines:typeof draftLines}|undefined;
const stocktakeUnits=new Map<string,Record<string,string>>();
export function resetStocktakeDemo(){stocktakeDraft=undefined;stocktakeUnits.clear();}

export const demoDispatchPlan={shipment_id:"201",shipment_revision:"1",scope_id:"7",references:[{id:"301",reference_number:"DEMO-FBA-001",revision:"1"},{id:"302",reference_number:"DEMO-FBA-002",revision:"0"}],bindings:[{id:"401",sku_id:"1001",sku_label:"1101 Black / S",carton_id:"DEMO-CARTON-1",order_number:"DEMO-ORDER-101",units:"80",assigned_units:"50"},{id:"402",sku_id:"1002",sku_label:"1101 Navy / M",carton_id:"DEMO-CARTON-2",order_number:"DEMO-ORDER-102",units:"20",assigned_units:"10"}],lines:[{reference_id:"301",binding_id:"401",units:"50"},{reference_id:"301",binding_id:"402",units:"10"}],transport:{carrier:"示例承运商",tracking_number:"DEMO-FBA-EXISTING"}};
let dispatchPlanDemo=structuredClone(demoDispatchPlan);
export function resetDispatchPlanDemo(long=false){dispatchPlanDemo=structuredClone(demoDispatchPlan);if(long)dispatchPlanDemo.bindings=Array.from({length:24},(_,index)=>({...demoDispatchPlan.bindings[index%2]!,id:String(401+index),sku_label:`示例款${index+1} Black / S`,carton_id:`DEMO-CARTON-${index+1}`}));}
export async function fictionalOperationsFetch(input: RequestInfo | URL, init?: RequestInit, receiptCase=""): Promise<Response> {
 await Promise.resolve();
 const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,window.location.href);
 const path=url.pathname; const method=init?.method || (input instanceof Request?input.method:"GET");
 const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
 const page=(items:unknown[])=>({items,total:items.length,page:1,page_size:50});
 if(path==="/api/stores")return json({configured:true,items:[{store_id:1,display_name:"示例店铺",report_source_scope_id:1}]});
 if(receiptCase==="stocktake"){
  if(path==="/api/production/inventory/availability")return json({...demoStock,items:demoSkus.slice(0,3).map(sku=>{
   const quantities={QUALIFIED:"30",PENDING:"0",DEFECTIVE:"0",...stocktakeUnits.get(sku.sku_id)};
   const total=Object.values(quantities).reduce((sum,value)=>sum+BigInt(value),0n);
   return {...sku,warehouse_id:"1",owner_id:"1",sku_label:sku.label,state:"ready",qualified_units:quantities.QUALIFIED,pending_units:quantities.PENDING,defective_units:quantities.DEFECTIVE,on_hand_units:total.toString(),free_available_units:(BigInt(quantities.QUALIFIED)>5n?BigInt(quantities.QUALIFIED)-5n:0n).toString(),reserved_units:"5",held_units:"0"};
  })});
  if(path==="/api/production/inventory/documents"&&method==="GET")return json(page(stocktakeDraft?[stocktakeDraft]:[]));
  if(["/api/production/inventory/plans","/api/production/inventory/loans"].includes(path))return json(page([]));
  if(path==="/api/production/inventory/documents"&&method==="POST"){
   const body=JSON.parse(typeof init?.body==="string"?init.body:"{}") as {lines:typeof draftLines};
   stocktakeDraft={...body,id:"701",revision:"1",status:"DRAFT"};return json(stocktakeDraft);
  }
  if(path==="/api/production/inventory/documents/701"&&method==="GET")return json(stocktakeDraft);
  if(path==="/api/production/inventory/documents/701/preview"&&stocktakeDraft)return json({id:"701",revision:stocktakeDraft.revision,preview_hash:"fictional-stocktake-preview",impacts:stocktakeDraft.lines.map(line=>({warehouse_id:"1",sku_id:line.sku_id,on_hand_before:"30",on_hand_after:line.units,free_before:"25",free_after:line.quality==="QUALIFIED"?String(Math.max(0,Number(line.units)-5)):"25"}))});
  if(path==="/api/production/inventory/documents/701/confirm"&&stocktakeDraft){
   for(const line of stocktakeDraft.lines)stocktakeUnits.set(line.sku_id,{...stocktakeUnits.get(line.sku_id),[line.quality]:line.units});
   stocktakeDraft={...stocktakeDraft,status:"POSTED",revision:"2"};return json(stocktakeDraft);
  }
 }
 if(path==="/api/production/inventory/warehouse-transit"&&url.searchParams.get("projection")==="dispatch-plan")return json(dispatchPlanDemo);
 if(path==="/api/production/fba/commands/references"&&method==="POST"){
  const body=JSON.parse(typeof init?.body==="string"?init.body:"{}") as {reference_id:string};dispatchPlanDemo.references.push({id:String(301+dispatchPlanDemo.references.length),reference_number:body.reference_id,revision:"0"});return json(dispatchPlanDemo);
 }
 if(path==="/api/production/fba/commands/dispatch-plan"&&method==="POST"){
  const body=JSON.parse(typeof init?.body==="string"?init.body:"{}") as {reference_link_id:string;lines:{binding_id:string;units:string}[]};dispatchPlanDemo.lines=[...dispatchPlanDemo.lines.filter(line=>line.reference_id!==body.reference_link_id),...body.lines.map(line=>({...line,reference_id:body.reference_link_id}))];const ref=dispatchPlanDemo.references.find(ref=>ref.id===body.reference_link_id);if(ref)ref.revision=String(Number(ref.revision)+1);for(const binding of dispatchPlanDemo.bindings)binding.assigned_units=dispatchPlanDemo.lines.filter(line=>line.binding_id===binding.id).reduce((sum,line)=>sum+BigInt(line.units),0n).toString();return json(dispatchPlanDemo);
 }

 if(path==="/api/production/inventory/overview-sheet/options")return json({today:"2026-12-10",reporting_timezone:"America/Los_Angeles",domestic:[{warehouse_id:"1",owner_id:"1",warehouse_name:"示例广州成品仓",owner_name:"示例货主",type:"OWN"}],fba:[{id:"1",warehouse_name:"示例FBA仓",store_evidence:"DEMO"}]});
 if(path==="/api/production/inventory/overview-sheet"){
  const large=receiptCase==="inventory-large-style",page=Number(url.searchParams.get("style_page")||1),styles=large?[{id:"200",style_code:"DEMO-1000",sku_count:556}]:Array.from({length:21},(_,i)=>({id:String(200+i),style_code:`DEMO-${1000+i}`,sku_count:2}));
  const quantity=(value:number)=>({value:String(value),state:"ready",partial:false,reason:""});
  const keys=["production.pending","production.pendingReceipt","domestic","available","transit","fba","unsellable","dispatched","units","returns","net",...(["week","month","quarter","year"].flatMap(period=>["units","returns","net"].flatMap(metric=>[`${period}.${metric}`,`${period}.previous.${metric}`])))];
  if(url.searchParams.get("totals_only")==="1")return json({version:"STORYBOOK-SHEET-ONLY",totals:Object.fromEntries(keys.map(key=>[key,quantity(large?1668:126)]))});
  const selected=url.searchParams.has('style_id')?styles.filter(style=>style.id===url.searchParams.get('style_id')):large?styles:styles.slice((page-1)*20,page*20),rows=selected.flatMap(style=>["S","M"].map((size,j)=>({sku_id:String(1001+styles.indexOf(style)*2+j),style_id:style.id,style_code:style.style_code,sku:`${style.style_code}-Black-${size}`,standard_color:"Black",standard_size:size,values:Object.fromEntries(keys.map(key=>[key,quantity(3)])),alert:{level:"normal",configurable:true}})));
  const displayedRows=large?Array.from({length:Math.min(50,556-(page-1)*50)},(_,i)=>({...rows[0]!,sku_id:String(1001+(page-1)*50+i),style_id:"200",style_code:"DEMO-1000",sku:`DEMO-1000-Black-${(page-1)*50+i+1}`,standard_size:String((page-1)*50+i+1)})):rows;
  const overview=url.searchParams.get('style_overview')==='1',detail=url.searchParams.has('style_id');
  return json({version:"STORYBOOK-SHEET-ONLY",today:"2026-12-10",as_of:"2026-12-10",reporting_timezone:"America/Los_Angeles",cumulative_from:"2026-11-01",rows:overview?[]:displayedRows,totals:Object.fromEntries(keys.map(key=>[key,quantity(overview?(large?1668:126):displayedRows.length*3)])),settings:{revision:"1",style_ids:styles.map(style=>style.id),sku_alert_settings:{},can_manage:true},resolved_scope:{domestic:{warehouse_id:"1",owner_id:"1"},fba:{id:"1",warehouse_id:"2",owner_id:"1"}},display_styles:styles,issues:[],...(overview?{style_summaries:styles.map(style=>({style_id:style.id,style_code:style.style_code,sku_count:style.sku_count,values:Object.fromEntries(keys.map(key=>[key,quantity(style.sku_count*3)])),members:["S","M"].map((size,j)=>({sku_id:String(1001+styles.indexOf(style)*2+j),style_id:style.id,style_code:style.style_code,sku:`${style.style_code}-Black-${size}`,standard_color:'Black',standard_size:size,values:{available:quantity(3)},alert:{level:'normal',configurable:true}}))}))}:detail?{}:{pagination:{page,page_size:50,total_pages:large?12:2,total_styles:large?1:21,total_skus:large?556:42},totals_scope:"page"})});
 }
 if(path==="/api/production/workbench")return json({version:1});
 if(path==="/api/production/skus")return json({items:demoSkus});
 if(path==="/api/production/factories")return json(page([{id:"11",name:"示例制衣厂",order_count:"2"}]));
 if(path==="/api/production/warehouses")return json(page([demoWarehouse,demoFba]));
 if(path==="/api/production/warehouses/1")return json(demoWarehouse);
 if(path==="/api/production/warehouses/2")return json(demoFba);
 if(path==="/api/production/orders")return json(page([demoOrder]));
 if(path==="/api/production/production-status-presets")return json({revision:"1",items:[{id:"1",label:"待生产",active:true},{id:"2",label:"车缝",active:true},{id:"3",label:"待入库",active:true}]});
 if(path==="/api/production/shipments/201")return json({id:"201",revision:"1",status:"CONFIRMED",business_number:"示例出货-201",destination_id:"2",owner_id:"1"});
 if(path==="/api/production/inventory/destination-state")return json({bindings:[demoReceiptBinding],...(receiptCase==="fba-import-reference"?{reference_dispatch:{references:[{id:"301",revision:"1"}],quantities:[{reference_id:"301",sku_id:"1001",shipped_units:"50",received_units:"30",settled_units:"0",pending_units:"20"}],bindings:[{reference_id:"301",binding_id:"801",units:"50",received_units:"30"}]}}:{})});
 if(path==="/api/production/fba/catalog-products")return json({identities:[],issues:[],store:"DEMO",catalog_version:"STORYBOOK_ONLY"});
 if(path==="/api/production/fba/state")return json(demoReceiptState);
 if(path==="/api/production/fba/uploads"){
  const filename=decodeURIComponent(new Headers(init?.headers).get("X-Original-Filename")||"示例收货.csv");
  const candidate={id:"901",event_key:"DEMO-MANUAL-30",units:"30",batch_id:"701",source_row:"2",business_date:"2026-12-09",match_kind:"BUSINESS" as const,same_allowed:receiptCase!=="fba-import-quantity",reason:receiptCase==="fba-import-quantity"?"数量变化":"已有同日接收"};
  const changed=receiptCase==="fba-import-business"||receiptCase==="fba-import-quantity"||receiptCase==="fba-import-unknown";
  const original=demoReceiptReport.rows[0]!;
  const rows=changed?[{...original,quantity:receiptCase!=="fba-import-quantity"?"30":"50",business_candidates:[candidate],existing_candidates:receiptCase!=="fba-import-quantity"?[candidate]:[],receipt_candidates:[]}]:receiptCase==="fba-import-dates"?[original,{...original,source_row:3,quantity:"5",business_date:"2026-12-10",raw:{...original.raw,"Date and Time":"2026-12-10T10:00:00-08:00"}}]:demoReceiptReport.rows;
  return json({...demoReceiptReport,filename,rows,...(filename.includes("已处理")?{status:"POSTED",resolved:[{source_row:"2",event_id:"901",decision:"SAME",evidence:"虚构已处理来源"}]}:{})});
 }
 if(path==="/api/production/inventory/availability")return json({...demoStock,items:demoSkus.slice(0,3).map(s=>({warehouse_id:"1",owner_id:"1",sku_id:s.sku_id,sku_label:s.label,style_code:s.style_code,standard_color:s.standard_color,standard_size:s.standard_size,on_hand_units:"30",qualified_units:"30",pending_units:"0",defective_units:"0",free_available_units:"25",state:"ready"}))});
 if(path==="/api/production/fba/commands/unified-save"){const body=JSON.parse(typeof init?.body==="string"?init.body:"{}") as {draft_payload?:unknown;operation_token?:string};receiptDraft=body.draft_payload;if(receiptCase==="fba-import-unknown"&&!simulatedUnknownKeys.has(body.operation_token||"")){simulatedUnknownKeys.add(body.operation_token||"");return json({error:{code:"simulated_connection_interrupted",message:"虚构连接中断，原操作已保留"}},503);}return json({id:"990",revision:"1",status:"DRAFT",source_kind:"MANUAL",draft_payload:receiptDraft,history:[]});}
 if(path.startsWith("/api/production/commands/")&&receiptCase==="fba-import-unknown")return json({id:"990",revision:"1",status:"DRAFT",source_kind:"MANUAL",draft_payload:receiptDraft,history:[]});
 if(path==="/api/production/fba/commands/unified-confirm")return json({id:"990",revision:"2",status:"POSTED",added_units:"0",linked_units:"30",history:[]});
 if(path==="/api/production/inventory/warehouse-transit"&&url.searchParams.get("projection")==="receipt-detail"){
  const received=receiptCase==="fba-detail-complete"?[10,10,10,10,20,20]:receiptCase==="fba-detail-overreceived"?[12,5,5,5,10,10]:[10,10,5,5,10,10],shipped=[10,10,10,10,20,20],unknown=url.searchParams.get("reference_id")==="302";
  const items=demoSkus.slice(0,6).map((sku,index)=>({...sku,sku_label:sku.code,shipped_units:unknown?null:String(shipped[index]),received_units:String(received[index]),pending_units:unknown?null:String(shipped[index]!-received[index]!),settled_units:unknown?null:"0"}));
  if(url.searchParams.get("view")==="sku-events"){
   const index=Math.max(0,items.findIndex(item=>item.sku_id===url.searchParams.get("sku_id"))),total=received[index]!,first=Math.ceil(total*.6);
   const events=[{id:"901",batch_id:"801",business_date:"2026-12-09",occurred_local:"2026-12-09",created_at:"2026-12-10T08:00:00Z",source_kind:"MANUAL",correction_of:null,units:String(first),quality:"QUALIFIED",reference_number:"DEMO-FBA-001",evidence:"虚构手工实收",report_links:[{batch_id:"701",source_row:"2",units:String(first),filename:"虚构后补报告.csv"}]},{id:"902",batch_id:"802",business_date:"2026-12-10",occurred_local:"2026-12-10",created_at:"2026-12-10T09:00:00Z",source_kind:"REPORT",correction_of:null,units:String(total-first),quality:"QUALIFIED",reference_number:"DEMO-FBA-001",evidence:"虚构另一批实际接收",report_links:[]}];
   const selected=events.filter(event=>(!url.searchParams.get("from_on")||event.business_date>=url.searchParams.get("from_on")!)&&(!url.searchParams.get("to_on")||event.business_date<=url.searchParams.get("to_on")!));
   return json({items:selected,page:1,page_size:50,total:selected.length,period_units:String(selected.reduce((n,item)=>n+Number(item.units),0))});
  }
  const displayed=receiptCase==="fba-detail-edge"?items.filter((_,index)=>index!==5).map((item,index)=>index===0?{...item,received_units:null,pending_units:null}:item):receiptCase==="fba-detail-empty"?[]:items;
  return json({items:displayed,summary:{shipped_units:unknown?null:receiptCase==="fba-detail-empty"?"0":receiptCase==="fba-detail-edge"?"60":"80",received_units:receiptCase==="fba-detail-empty"?"0":receiptCase==="fba-detail-edge"?null:receiptCase==="fba-detail-complete"?"80":receiptCase==="fba-detail-overreceived"?"47":"50",pending_units:receiptCase==="fba-detail-empty"?"0":unknown||receiptCase==="fba-detail-edge"?null:receiptCase==="fba-detail-complete"?"0":receiptCase==="fba-detail-overreceived"?"35":"30",settled_units:unknown?null:"0",overreceived_units:receiptCase==="fba-detail-overreceived"?"2":"0",sku_count:String(displayed.length)},scope_revision:"1",reference_allocation_unknown:unknown,page:1,page_size:20,total:displayed.length?1:0});
 }
 if(path==="/api/production/inventory/warehouse-transit"&&url.searchParams.get("projection")==="followup"){
  const shipments=[
   {id:"201",label:"示例出货-201",shipped_units:"80",received_units:"30",shipment_count:"1",reference_numbers:"DEMO-FBA-001",references:[{id:"301",reference_number:"DEMO-FBA-001"}],orders:[{order_id:"101",order_number:demoOrder.business_number},{order_id:"102",order_number:"示例订单-同款补单"}],source_names:"示例成品仓",transport_status:"IN_TRANSIT",estimated_arrival:"2026-12-16T10:00:00Z"},
   {id:"202",label:"示例出货-多货件",shipped_units:"20",received_units:"0",shipment_count:"1",reference_numbers:"DEMO-FBA-002, DEMO-FBA-003",references:[{id:"302",reference_number:"DEMO-FBA-002"},{id:"303",reference_number:"DEMO-FBA-003"}],orders:[{order_id:"101",order_number:demoOrder.business_number}],source_names:"示例成品仓",transport_status:"EXCEPTION",estimated_arrival:"2026-12-17T10:00:00Z"},
   {id:"203",label:"示例出货-待补号",shipped_units:"15",received_units:"0",shipment_count:"1",reference_numbers:"",references:[],orders:[{order_id:"101",order_number:demoOrder.business_number}],source_names:"示例成品仓",transport_status:"UNREGISTERED",estimated_arrival:null},
  ];
  const orders=[{id:"101",label:demoOrder.business_number,shipped_units:"80",received_units:"20",shipment_count:"2",reference_numbers:"; DEMO-FBA-001; DEMO-FBA-002, DEMO-FBA-003",transport_status:"MIXED",estimated_arrival:"2026-12-16T10:00:00Z"},{id:"102",label:"示例订单-同款补单",shipped_units:"20",received_units:"10",shipment_count:"1",reference_numbers:"DEMO-FBA-001",transport_status:"IN_TRANSIT",estimated_arrival:"2026-12-16T10:00:00Z"}];
  const registration=url.searchParams.get("registration")||"registered";
  const group=url.searchParams.get("group")||"shipment",orderId=url.searchParams.get("order_id"),state=url.searchParams.get("state")||"active",node=url.searchParams.get("node"),q=(url.searchParams.get("q")||"").toLocaleLowerCase();
  const rows=(group==="order"?orders:shipments.filter(item=>(registration==="pending"?!item.references.length:!!item.references.length)&&(!orderId||item.orders.some(order=>order.order_id===orderId)))).filter(item=>(!q||JSON.stringify(item).toLocaleLowerCase().includes(q))&&(!node||item.transport_status===node)&&(state==="all"||state==="complete"?state==="all"||item.received_units===item.shipped_units:state==="pending"?item.received_units==="0":state==="partial"?BigInt(item.received_units)>0n&&BigInt(item.received_units)<BigInt(item.shipped_units):BigInt(item.received_units)<BigInt(item.shipped_units)));
  return json({...page(rows),group});
 }
 if(path==="/api/production/inventory/transport-state" || path==="/api/production/inventory/warehouse-transit")return json({...page(url.searchParams.get("group")==="order"?[{id:"101",label:"示例订单-分批生产",shipped_units:"80",received_units:"30",shipment_count:"2",reference_numbers:"DEMO-FBA-001 / 002",source_names:"示例成品仓",transport_status:"IN_TRANSIT"}]:[{id:"201",label:"示例出货-201",shipped_units:"80",received_units:"30",shipment_count:"1",reference_numbers:"DEMO-FBA-001",references:[{id:"301",reference_number:"DEMO-FBA-001"}],orders:[{order_id:"101",order_number:demoOrder.business_number}],source_names:"示例成品仓",transport_status:"IN_TRANSIT",estimated_arrival:"2026-12-16T10:00:00Z"}]),group:url.searchParams.get("group")||"shipment"});
 if(path==="/api/production/sources/orders/check")return json({candidates:[]});
 if(path.startsWith("/api/production/inventory/documents")&&path.endsWith("/preview")){
  const skus=[...new Set(draftLines.map(line=>line.sku_id))];
  return json({id:"701",revision:"1",preview_hash:"storybook-fictional-preview",impacts:skus.map(sku_id=>{const lines=draftLines.filter(line=>line.sku_id===sku_id);return {warehouse_id:"1",sku_id,on_hand_before:"30",on_hand_after:(30n+lines.reduce((n,l)=>n+BigInt(l.units),0n)).toString(),free_before:"25",free_after:(25n+lines.filter(l=>l.quality==="QUALIFIED").reduce((n,l)=>n+BigInt(l.units),0n)).toString()};})});
 }
 if(path.startsWith("/api/production/inventory/documents") && method!=="GET"){
  const body=typeof init?.body==="string"?JSON.parse(init.body) as {lines?:typeof draftLines}:{};
  if(body.lines)draftLines=body.lines;
  return json({id:"701",revision:"1",status:path.endsWith("/confirm")?"POSTED":"DRAFT"});
 }
 if(path.startsWith("/api/production/orders/101"))return json(demoOrder);
 return json({error:{code:"storybook_fixture_missing",message:"此交互未配置虚构响应；未发送真实请求。"}},422);
}
