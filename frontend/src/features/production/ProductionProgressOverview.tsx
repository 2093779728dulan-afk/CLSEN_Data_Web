import { businessStoreBoundary } from "../../api/businessStore";
import { Disclosure } from "../../design-system";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { requestApi } from "../../api/client";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Input, LinkButton, Menu, Pagination, StatusMessage } from "../../design-system";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { useLoad, useSearchDraft } from "./useProductionApi";
import { ProductionProgressFlow } from "./ProductionProgressFlow";
import { Search } from "lucide-react";
import { OrderStageBoard, OverviewWarehouseDrawer } from "./ProductionOverviewPanels";
import { ProductionTraceDrawer } from "./ProductionTraceDrawer";
import { chainNotices, chainNextStage, type ChainNotice, orderTrace, shipmentTrace, chainTrace, focusedChainGroup, orderShipments, type ChainPage, type ChainGroup, type TraceNode, type TraceGraph } from "./productionTrace";
import { useProductionLeave } from "./useProductionLeave";
import { ChainRecordList, chainRecordPageSize } from "./ChainRecordList";
import { OrderCompletionAction } from "./OrderCompletionAction";
import { OverviewTransitOpening } from "./OverviewTransitOpening";
import { OrderProgressDialog } from "./OrderProgressDialog";
import { ArrivalVerificationWindow } from "./ArrivalVerification";
import type { Document, Sku } from "./types";
import type { TransitItem } from "./WarehouseTransit";
import type { OverviewGuard } from "./stockOverview";
import styles from "./ProductionProgressFlow.module.css";
type Directory={id:string;name:string;type?:string;status?:string;country?:string};
function useDirectory(path:string,refresh:number,enabled=true) {
 const lastRefresh=useRef(0);
 const {generation,registerSensitivePurge,productionReads}=useAuthzGeneration();
 const revision=useSyncExternalStore(productionReads.subscribe,productionReads.version);
 const key=`${generation}:${refresh}:${revision}:${path}`,cacheKey=`directory:${path}`;
 const [state,setState]=useState<{owner:typeof productionReads;key:string;items:Directory[];complete?:boolean;error?:string}|undefined>(()=>({owner:productionReads,key,items:productionReads.peek<Directory[]>(cacheKey)||[]}));
 useEffect(()=>registerSensitivePurge(()=>setState(undefined)),[registerSensitivePurge]);
 useEffect(()=>{if(!enabled)return;let active=true;const force=lastRefresh.current!==refresh;lastRefresh.current=refresh;const job=productionReads.read(cacheKey,async signal=>{const items:Directory[]=[];let pages=1;for(let page=1;page<=pages;page++){const result=await requestApi<{items:Directory[];total:number;page_size:number}>(`${path}${path.includes("?")?"&":"?"}page=${page}`,{signal});items.push(...result.items);pages=Math.ceil(result.total/(result.page_size||20));}return items;},force?0:300_000);void job.promise.then(items=>{if(active&&!job.controller.signal.aborted)setState({owner:productionReads,key,items,complete:true});}).catch((error:unknown)=>{if(active&&!job.controller.signal.aborted)setState({owner:productionReads,key,items:[],complete:true,error:error instanceof Error?error.message:"目录读取失败"});});return()=>{active=false;};},[path,key,cacheKey,productionReads,refresh,enabled]);
 return {loading:enabled&&(state?.key!==key||!state?.complete),value:state?.owner===productionReads?{items:state.items}:undefined,error:state?.owner===productionReads&&state.key===key?state.error:undefined};
}
const pageNumber=(v:string|null)=>v&&/^[1-9][0-9]*$/.test(v)&&Number(v)<=1000000?Number(v):1;
function chainRecordPage(total: number, requested: number, selectedIndex = -1) {
  const desired = requested || (selectedIndex < 0 ? 1 : Math.floor(selectedIndex / chainRecordPageSize) + 1);
  return Math.max(1, Math.min(desired, Math.ceil(total / chainRecordPageSize) || 1));
}

function Chain({title,subtitle,graph,open,actions,highlighted,notices=[]}:{title:string;subtitle:string;graph:TraceGraph;open:(node:TraceNode,trigger:HTMLElement)=>void;actions?:ReactNode;highlighted?:boolean;notices?:ChainNotice[]}) {
 const codes=graph.nodes.find(node=>node.stage==="order")?.styleCodes;
 return <article tabIndex={-1} data-search-match={highlighted||undefined} data-expanded-chain={graph.nodes.length>3||undefined} className={styles.root} aria-label={title} aria-description={subtitle}><header className={styles.rootHeader}><div className={styles.chainIdentity}><strong title={`${title} · ${subtitle}`}>{title}</strong>{!!codes?.length&&<span className={styles.chainCodes}>款号 {codes.join("、")}</span>}</div><div className={styles.chainNotices}>{notices.map(notice=><span key={notice.text} data-tone={notice.tone}>{notice.text}</span>)}</div><div className={styles.chainActions}>{actions}</div></header><ProductionProgressFlow graph={graph} onOpen={open} label={title}/></article>;
}
function revealChain(trigger:HTMLElement) {
 const article=trigger.closest("[data-chain-group]")?.querySelector<HTMLElement>("article");
 requestAnimationFrame(()=>{article?.focus({preventScroll:true});article?.scrollIntoView({block:"start"});});
}
function routeTitle(group:ChainGroup,warehouses:Directory[]) {
 const factories=[...new Set(group.orders.map(o=>o.factory_name||"工厂待核"))];
 const receipts=[...new Set(group.orders.map(o=>warehouses.find(w=>w.id===o.receipt_warehouse_id)?.name).filter(Boolean))];
 const destinations=group.shipments.length?[...new Set(group.shipments.map(s=>s.destination_name||"目的仓待登记"))]:[...new Set(group.orders.map(o=>warehouses.find(w=>o.destination_type==="WAREHOUSE"&&w.id===o.destination_id)?.name||o.destination).filter(Boolean))].map(name=>`计划 ${name}`);
 return [...(group.orders.length?[factories.join("、"),receipts.join("、")||"生产直发或入库仓待核"]:[group.shipments[0]?.source_name||"来源待核"]),destinations.join("、")||"目的仓待登记"].join(" → ");
}
export default function ProductionProgressOverview({canWrite,viewSwitch}:{canWrite:boolean;viewSwitch?:ReactNode}) {
 const [params,setParams]=useSearchParams();const location=useLocation();const navigate=useNavigate();const {generation,preferenceScope,registerSensitivePurge}=useAuthzGeneration();
 const [refresh,setRefresh]=useState(0);const [query,setQuery]=useSearchDraft(params.get("q")||"");const [notice,setNotice]=useState("");
 const [editor,setEditor]=useState<{order:Document;trigger:HTMLElement}>();const [arrival,setArrival]=useState<{item:TransitItem;trigger:HTMLElement}>();
 const [completionGuards,setCompletionGuards]=useState<Record<string,{busy:boolean;unknown:boolean}>>({});
 const completionGuard=useCallback((id:string,busy:boolean,unknown:boolean)=>setCompletionGuards(previous=>previous[id]?.busy===busy&&previous[id]?.unknown===unknown?previous:{...previous,[id]:{busy,unknown}}),[]);
 const [transportGuard,setTransportGuard]=useState<OverviewGuard>({dirty:false,busy:false,unknown:false});
 const transportGuardChanged=useCallback((guard:OverviewGuard)=>setTransportGuard(previous=>previous.dirty===guard.dirty&&previous.busy===guard.busy&&previous.unknown===guard.unknown?previous:guard),[]);

 const chainFocus=useRef<HTMLElement|null>(null);const warehouseFocus=useRef<HTMLElement|null>(null);const focus=useRef<HTMLElement|null>(null);const switchRef=useRef<HTMLDivElement>(null);
 useEffect(()=>registerSensitivePurge(()=>{setEditor(undefined);setArrival(undefined);setNotice("");setCompletionGuards({});setTransportGuard({dirty:false,busy:false,unknown:false});focus.current=null;}),[registerSensitivePurge]);
 const q=params.get("q")||"",factory=params.get("factory")||"",warehouse=params.get("warehouse")||"";
 const recordState=params.get("record_state")==="draft"?"draft":params.get("record_state")==="all"?"all":"confirmed";
 const productionProgress=params.get("progress")==="completed"?"completed":params.get("progress")==="active"?"active":"all";
 const chainProgress=params.get("chain_progress")==="completed"?"completed":params.get("chain_progress")==="all"?"all":"active";
 const page=pageNumber(params.get("page"));const kind=params.get("trace_kind")||"",target=params.get("trace_id")||"",stage=params.get("trace_stage")||"";
 const validTarget=/^[1-9][0-9]*$/.test(target)&&["order","shipment"].includes(kind);
 const paramsWriter=useRef(setParams);paramsWriter.current=setParams;
 const change=useCallback((values:Record<string,string>)=>paramsWriter.current(previous=>{const next=new URLSearchParams(previous);for(const [k,v] of Object.entries(values)){if(v)next.set(k,v);else next.delete(k);}return next;}),[]);
 const reset={page:"",batch_page:"",branch_order:"",branch_page:"",expand_chain:"",focus_order:"",trace_kind:"",trace_id:"",trace_stage:"",trace_summary:"",receipt_edit:"",receipt_orders:"",receipt_draft:""};
 const filter=(key:string,value:string)=>change({...reset,[key]:value});
 const chains=useLoad<ChainPage>(`/api/production/inventory/progress-chains?${new URLSearchParams({page:String(page),page_size:"5",q,factory,warehouse_id:warehouse,progress:productionProgress,chain_progress:chainProgress,record_state:recordState})}`,refresh,true,true);
 const recordScopeConfirmed=recordState==="all"||chains.value?.record_state===recordState;
 const inPage=chains.value?.items.some(g=>(kind==="order"?g.orders:[...g.shipments,...(g.related_shipments||[])]).some(r=>r.id===target));
 const targetChains=useLoad<ChainPage>(`/api/production/inventory/progress-chains?${new URLSearchParams({trace_kind:kind,trace_id:target,page_size:"5"})}`,refresh,validTarget&&!inPage&&!chains.loading,true);
 const [supportReady,setSupportReady]=useState(false);
 useEffect(()=>{if(!chains.initialLoading&&!targetChains.initialLoading)setSupportReady(true);},[chains.initialLoading,targetChains.initialLoading]);
 const [filtersOpen,setFiltersOpen]=useState(false);
 const factories=useDirectory("/api/production/factories?status=",refresh,filtersOpen||!!factory),warehouses=useDirectory("/api/production/warehouses",refresh);
 const catalog=useLoad<{items:Sku[]}>("/api/production/skus?contract_version=2",refresh);
 const stock=useLoad<{items:{warehouse_id:string;owner_id:string;on_hand_units:string|null}[];scopes:{warehouse_id:string;owner_id:string}[]}>("/api/production/inventory/availability?projection=summary",refresh,supportReady);
 const stockWarehouse=params.get("stock_warehouse")||"";
 const groups=useMemo(()=>validTarget&&!inPage?(targetChains.value?.detail_scope==="complete_chain_groups"?targetChains.value.items:[]):chains.value?.detail_scope==="complete_chain_groups"&&recordScopeConfirmed?chains.value.items:[],[validTarget,inPage,targetChains.value,chains.value,recordScopeConfirmed]);
 const scope=`${preferenceScope}:${generation}`;
 const allOrders=groups.flatMap(g=>g.orders),allBatches=groups.flatMap(g=>[...g.shipments,...(g.related_shipments||[])]);
 const exactSearch=q.trim()?allOrders.filter(order=>[order.business_number,order.system_number].some(number=>number?.toLocaleLowerCase()===q.trim().toLocaleLowerCase())):[];
 const focused=params.get("focus_order")||(validTarget&&kind==="order"&&params.get("trace_summary")!=="1"?target:"")||(params.get("trace_summary")!=="1"&&exactSearch.length===1?exactSearch[0]!.id:"");
 const graphs=useMemo(()=>groups.map(group=>({group,graph:chainTrace(group,scope,group.orders.some(o=>o.id===focused)?focused:undefined,catalog.value?.items||[])})),[groups,scope,focused,catalog.value?.items]);
 const selectedGroup=groups.find(g=>(kind==="order"?g.orders:[...g.shipments,...(g.related_shipments||[])]).some(r=>r.id===target));
 const scopedGroup=selectedGroup?focusedChainGroup(selectedGroup,focused):undefined;
 useEffect(()=>{
  if(!validTarget||!selectedGroup||selectedGroup.orders.some(order=>order.status==="VOID"))return;
  const actualProgress=selectedGroup.completed?"completed":"active";
  if(chainProgress!==actualProgress)change({chain_progress:actualProgress});
 },[validTarget,selectedGroup,chainProgress,change]);
 const selectedOrder=allOrders.find(o=>kind==="order"&&o.id===target),selectedBatch=allBatches.find(b=>kind==="shipment"&&b.id===target);
 const selected=params.get("trace_summary")==="1"?graphs.flatMap(v=>v.graph.nodes).find(n=>n.kind===kind&&n.rootId===target&&n.stage===stage):graphs.flatMap(v=>v.graph.nodes).find(n=>!n.summary&&n.kind===kind&&n.rootId===target&&n.stage===stage)||(selectedOrder?orderTrace(selectedOrder,scope,catalog.value?.items||[]).nodes.find(n=>n.stage===stage):selectedBatch?shipmentTrace(selectedBatch,scope).nodes.find(n=>n.stage===stage):undefined);
 const open=useCallback((node:TraceNode,trigger:HTMLElement)=>{
  focus.current=trigger;
  const sourceGroup=groups.find(item=>(node.kind==="order"?item.orders:item.shipments).some(record=>record.id===node.rootId));
  const group=sourceGroup?focusedChainGroup(sourceGroup,focused):undefined;
  const single=node.summary&&node.stage==="transport"&&group?.shipments.length===1?group.shipments[0]:undefined;
  change({trace_kind:single?"shipment":node.kind,trace_id:single?.id||node.rootId,trace_stage:node.stage,trace_summary:single?"":node.summary?"1":""});
 },[change,groups,focused]);
 const drawerBatch=selected?.summary&&selected.stage==="transport"&&scopedGroup?.shipments.length===1?scopedGroup.shipments[0]:selectedBatch;
 const drawerNode=selected?.summary&&selected.stage==="transport"&&drawerBatch?shipmentTrace(drawerBatch,scope).nodes.find(node=>node.stage==="transport")||selected:selected;

 const close=()=>change({trace_stage:"",trace_summary:"",receipt_edit:"",receipt_orders:"",receipt_draft:""});const linkState={overviewReturn:`${location.pathname}${location.search}`};
 const savedOrder=(order:Document)=>{setRefresh(v=>v+1);setNotice(`订单 ${order.business_number||order.system_number} 完成状态已更新；生产完成与总链路到齐分别显示。`);change({trace_kind:"",trace_id:"",trace_stage:"",trace_summary:""});switchRef.current?.querySelector<HTMLButtonElement>("button")?.focus();};
 return <div className={styles.page}>{!arrival&&params.get("receipt_edit")!=="1"&&<OverviewLeaveGuard dirty={transportGuard.dirty} busy={transportGuard.busy||Object.values(completionGuards).some(v=>v.busy)} unknown={transportGuard.unknown||Object.values(completionGuards).some(v=>v.unknown)}/>}
 <header className={styles.header}><div className={styles.heading}><h1>业务总览</h1>{viewSwitch}</div><Menu label="更多" items={[
  {id:"orders",label:"订单办理",onSelect:()=>{void navigate("/production/orders",{state:linkState});}},
  ...(canWrite?[{id:"new-shipment",label:"新建仓库出货",onSelect:()=>{void navigate(`/production/shipments/intake?${new URLSearchParams({return_to:linkState.overviewReturn})}`,{state:linkState});}}]:[]),
  {id:"shipments",label:"出货批次",onSelect:()=>{void navigate("/production/shipments",{state:linkState});}},
  {id:"table",label:"表格与导出",onSelect:()=>change({overview_view:"table"})},
  {id:"refresh",label:"刷新",onSelect:()=>setRefresh(v=>v+1)}
 ]}/></header>
 <div className={styles.scopeBar}><strong>{businessStoreBoundary().storeId===undefined?"当前站点业务":"当前店铺业务"}</strong><span>国内仓按全仓统计</span><span>FBA按已授权店铺统计</span></div>
 <div className={styles.toolbar}><form className={styles.searchForm} onSubmit={e=>{e.preventDefault();filter("q",query.trim());}}><Input aria-label="搜索订单、款号或出货批次" placeholder="搜索款号、订单或出货批次" value={query} onChange={e=>setQuery(e.target.value)}/><Button type="submit" variant="quiet" icon={<Search size={18}/>} aria-label="搜索" title="搜索"/></form>
 <Disclosure className={styles.filterPanel} onToggle={event=>setFiltersOpen(event.currentTarget.open)}><summary>筛选{[factory,warehouse,productionProgress!=="all"?productionProgress:""].filter(Boolean).length?` · ${[factory,warehouse,productionProgress!=="all"?productionProgress:""].filter(Boolean).length}`:""}</summary><div className={styles.filters}><label>生产工厂 <select value={factory} disabled={factories.loading} aria-busy={factories.loading} onChange={e=>filter("factory",e.target.value)}><option value="">全部工厂</option>{factories.value?.items.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>仓库 <select value={warehouse} onChange={e=>filter("warehouse",e.target.value)}><option value="">全部仓库</option>{warehouses.value?.items.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label><label>生产跟进 <select aria-label="生产人工完成状态" value={productionProgress} onChange={e=>filter("progress",e.target.value)}><option value="all">全部生产状态</option><option value="active">人工未完成</option><option value="completed">人工已完成</option></select></label>{(q||factory||warehouse||target||productionProgress!=="all")&&<Button variant="quiet" onClick={()=>change({...reset,q:"",factory:"",warehouse:"",progress:"all"})}>清空筛选与定位</Button>}</div></Disclosure></div>

 {(factories.error||warehouses.error)&&<StatusMessage kind="danger" title="筛选目录读取失败" action={<Button onClick={()=>setRefresh(v=>v+1)}>重试目录</Button>}>{factories.error||warehouses.error}</StatusMessage>}
 {notice&&<StatusMessage kind="success" title={notice}/>}{(target||kind)&&!validTarget&&<StatusMessage kind="warning" title="链路定位参数无效">清除定位后重新选择原单据。</StatusMessage>}
 {validTarget&&<div className={styles.locator} role="status"><span>已定位{kind==="order"?"生产订单":"出货批次"}的完整链路</span><Button variant="quiet" onClick={()=>change({trace_kind:"",trace_id:"",trace_stage:"",trace_summary:""})}>返回分页结果</Button></div>}
 <div className={styles.recordSwitch} role="group" aria-label="业务记录范围">{[{key:"confirmed",label:"正式业务"},{key:"draft",label:"下单草稿"},{key:"all",label:"正式及草稿"}].map(option=><Button key={option.key} variant="quiet" aria-pressed={recordState===option.key} onClick={()=>change({...reset,record_state:option.key,chain_progress:"active"})}>{option.label}</Button>)}</div>
 <section ref={chainFocus} tabIndex={-1} className={styles.section} aria-label="完整业务链路"><div className={styles.sectionHeader}><h2>{recordState==="draft"?"下单草稿":"下单至目的仓入库"} · {validTarget&&!inPage?groups.length:(recordScopeConfirmed?chains.value?.total:undefined)??"待核"} 条链路</h2><div hidden={recordState==="draft"} className={styles.actions} ref={switchRef} role="group" aria-label="总链路完成状态">{[{key:"active",label:"进行中"},{key:"completed",label:"已完成"},{key:"all",label:"全部"}].map(v=><Button key={v.key} variant="quiet" aria-pressed={chainProgress===v.key} onClick={()=>filter("chain_progress",v.key)}>{v.label} {(recordScopeConfirmed?chains.value?.chain_counts[v.key as "active"|"completed"|"all"]:undefined)??""}</Button>)}</div></div>
 {(chains.error||targetChains.error||chains.value&&chains.value.detail_scope!=="complete_chain_groups")&&<StatusMessage kind="danger" title="完整链路读取失败" action={<Button onClick={()=>setRefresh(v=>v+1)}>重试链路</Button>}>{chains.error||targetChains.error||"未返回完整链路范围，请核对服务版本。"}</StatusMessage>}{(chains.initialLoading||targetChains.initialLoading)&&<p role="status">正在读取完整链路…</p>}
 {!validTarget&&chains.current&&!recordScopeConfirmed&&<StatusMessage kind="warning" title="业务记录范围尚未确认" action={<Button onClick={()=>filter("record_state","all")}>查看正式及草稿</Button>}>当前服务未确认分开的记录范围，可选择合并查看原记录。</StatusMessage>}
 <OverviewTransitOpening refresh={refresh} warehouse={warehouse} query={q} catalog={catalog.value?.items||[]} enabled={supportReady&&!factory&&chainProgress!=="completed"&&recordState!=="draft"} retry={()=>setRefresh(v=>v+1)}/>
 <div className={styles.groupRecords}>{graphs.map(({group,graph})=>{
  if(group.orders.length>0&&group.orders.every(order=>order.status==="VOID")&&!group.shipments.length)return <StatusMessage key={group.id} kind="info" title="订单已作废" action={<LinkButton to={`/production/orders/${group.orders[0]!.id}`}>查看订单记录</LinkButton>}>已退出履约跟进，历史记录可继续查看。</StatusMessage>;
  const focusOrder=group.orders.find(o=>o.id===focused);
  const expanded=params.get("expand_chain")===group.id||group.orders.some(o=>o.id===params.get("branch_order"))||!!focusOrder||kind==="shipment"&&group.shipments.some(batch=>batch.id===target);
  const visibleBatches=focusOrder?orderShipments(focusOrder,group.shipments):group.shipments;
  const orderPage=chainRecordPage(group.orders.length,params.has("branch_page")?pageNumber(params.get("branch_page")):0,group.orders.findIndex(order=>order.id===focusOrder?.id));
  const batchPage=chainRecordPage(visibleBatches.length,params.has("batch_page")?pageNumber(params.get("batch_page")):0,visibleBatches.findIndex(batch=>kind==="shipment"&&batch.id===target));
  const scoped=focusedChainGroup(group,focusOrder?.id),notices:ChainNotice[]=group.completed?[...chainNotices(scoped),{text:"总链路已完成",tone:"done",stage:"destination"}]:chainNotices(scoped),next=chainNextStage(graph,notices),nextNode=graph.nodes.find(node=>node.stage===next.stage);const title=focusOrder?`订单 ${focusOrder.business_number||focusOrder.system_number}`:group.orders.length===1?`订单 ${group.orders[0]!.business_number||group.orders[0]!.system_number}`:group.orders.length?`同路径订单组 · ${group.orders.length} 笔`:`独立出货 · ${group.shipments.length} 批`;
  return <div key={group.id} className={styles.group} data-chain-group={group.id}>
   <Chain highlighted={!!q} title={title} subtitle={routeTitle(group,warehouses.value?.items||[])} graph={graph} open={open} notices={notices} actions={<>{nextNode&&<Button variant="secondary" onClick={event=>open(nextNode,event.currentTarget)}>{canWrite?next.label:"查看进度"}</Button>}<Button variant="quiet" aria-expanded={expanded} onClick={()=>change({expand_chain:expanded?"":group.id,branch_order:"",branch_page:"",batch_page:"",focus_order:"",trace_kind:"",trace_id:"",trace_stage:"",trace_summary:expanded?"1":""})}>{expanded?"收起订单与批次":"展开订单与批次"}</Button></>}/>

   {expanded&&<div className={styles.groupDetails}>
    <ChainRecordList group={group} scope={scope} catalog={catalog.value?.items||[]} focusedOrder={focusOrder?.id} selectedBatch={kind==="shipment"?target:undefined} orderPage={orderPage} batchPage={batchPage}
      onOrderPage={page=>change({branch_page:String(page)})} onBatchPage={page=>change({batch_page:String(page)})}
      onOrder={(order,trigger)=>{change({expand_chain:group.id,focus_order:order.id,branch_page:String(Math.floor(group.orders.findIndex(item=>item.id===order.id)/chainRecordPageSize)+1),batch_page:"",trace_kind:"",trace_id:"",trace_stage:"",trace_summary:""});revealChain(trigger);}}
      onGroup={trigger=>{change({expand_chain:group.id,focus_order:"",trace_kind:"",trace_id:"",trace_stage:"",trace_summary:"1",branch_page:"",batch_page:""});revealChain(trigger);}}
      onBatch={(batch,trigger)=>open(shipmentTrace(batch,scope).nodes.find(node=>node.stage==="dispatch")!,trigger)}
      orderActions={order=><OrderCompletionAction order={order} canWrite={canWrite} blocked={!chains.current||chains.loading} reload={()=>setRefresh(v=>v+1)} saved={savedOrder} onGuardChange={completionGuard}/>}/>
   </div>}
  </div>;
 })}</div>
 {!chains.loading&&!targetChains.loading&&!groups.length&&!chains.error&&!targetChains.error&&(recordScopeConfirmed||validTarget)&&<p>{validTarget?"当前站点没有此单据的链路。":"当前筛选没有链路，可切换已完成或全部查看历史。"}</p>}
 {stage&&!selected&&!chains.loading&&!targetChains.loading&&<StatusMessage kind="warning" title="当前单据没有此环节，请重新选择节点"/>}
 {!validTarget&&chains.value&&(chains.value.total>5||chains.value.page>1)&&<Pagination itemLabel="链路" page={chains.value.page} totalItems={chains.value.total} totalPages={Math.max(1,Math.ceil(chains.value.total/5))} onPageChange={v=>change({...reset,page:String(v)})}/>}
 </section>
 <aside className={styles.support} aria-label="库存与订单阶段"><section><h2>仓库当前在库</h2>{stock.error&&<StatusMessage kind="danger" title="库存读取失败">{stock.error}</StatusMessage>}{[{key:"domestic",label:"国内仓 · 全仓库存"},{key:"fba",label:businessStoreBoundary().storeId===undefined?"FBA仓库存":"本店FBA库存"},{key:"other",label:"其他仓库库存"}].map(category=>{
 const list=warehouses.value?.items.filter(w=>w.status==="ACTIVE"&&(!warehouse||w.id===warehouse)&&(w.type==="FBA"?"fba":["CN","中国","China"].includes(w.country||"")?"domestic":"other")===category.key)||[];
 return !!list.length&&<div key={category.key} className={styles.warehouseGroup}><h3>{category.label}</h3>{list.map(w=>{const scopes=stock.value?.scopes.filter(scope=>scope.warehouse_id===w.id)||[],items=stock.value?.items.filter(item=>item.warehouse_id===w.id)||[];const known=!!scopes.length&&scopes.every(scope=>items.some(item=>item.owner_id===scope.owner_id))&&items.every(item=>item.on_hand_units!==null);return <p key={w.id}><Button variant="quiet" data-overview-warehouse={w.id} aria-label={`查看${w.name}库存`} onClick={e=>{warehouseFocus.current=e.currentTarget;change({stock_warehouse:w.id,stock_owner:"",stock_q:"",stock_state:""});}}>{w.name}</Button><strong>{known?`${items.reduce((n,item)=>n+BigInt(item.on_hand_units!),0n).toLocaleString("zh-CN")} 件`:(!supportReady||stock.loading)?"读取中":scopes.length?"数量待核":w.type==="FBA"?"尚未接入":"尚未建账"}</strong></p>;})}</div>;
 })}</section><OrderStageBoard enabled={supportReady} refresh={refresh} catalog={catalog.value?.items||[]} selectedOrderId={kind==="order"?target:undefined} page={pageNumber(params.get("order_stage_page"))} reload={()=>setRefresh(v=>v+1)} onPage={page=>change({order_stage_page:String(page)})} onOrder={order=>{change({...reset,trace_kind:"order",trace_id:order.id,focus_order:order.id});chainFocus.current?.focus({preventScroll:true});chainFocus.current?.scrollIntoView({block:"start"});}}/></aside>
 {stockWarehouse&&/^[1-9][0-9]*$/.test(stockWarehouse)&&!editor&&!arrival&&<OverviewWarehouseDrawer key={stockWarehouse} id={stockWarehouse} owner={params.get("stock_owner")||""} catalog={catalog.value?.items||[]} refresh={refresh} reload={()=>setRefresh(v=>v+1)} onOwner={owner=>change({stock_owner:owner,stock_q:"",stock_state:""})} close={()=>change({stock_warehouse:"",stock_owner:"",stock_q:"",stock_state:""})} returnFocus={warehouseFocus}/>}
 {selected&&selectedOrder?.status!=="VOID"&&!stockWarehouse&&!editor&&!arrival&&<ProductionTraceDrawer node={drawerNode!} order={selectedOrder} batch={drawerBatch} group={scopedGroup} warehouses={warehouses.value?.items||[]} catalog={catalog.value?.items||[]} refresh={refresh} close={close} canWrite={canWrite} linkState={linkState} returnFocus={focus} notice={notice} operationLocked={transportGuard.busy||transportGuard.unknown} receiptOrders={params.get("receipt_edit")==="1"?params.get("receipt_orders")||undefined:undefined} receiptDraft={params.get("receipt_draft")||undefined} onReceive={orders=>change({receipt_edit:"1",receipt_orders:orders.map(o=>`${o.id}:${o.revision}`).join(","),receipt_draft:""})} onReceiptDraft={id=>change({receipt_draft:id})} onReceiptSaved={()=>{setNotice("本批成品入库已确认，数量和库存已按原记录更新。");change({receipt_edit:"",receipt_orders:"",receipt_draft:""});setRefresh(v=>v+1);}} onTransportGuard={transportGuardChanged} onTransportSaved={()=>{setNotice("运输记录已保存，物流与实收入库分别显示。");setRefresh(v=>v+1);}} onProduce={(order,trigger)=>setEditor({order,trigger})} onArrival={(item,trigger)=>setArrival({item,trigger})} onOrder={(id,trigger)=>{focus.current=trigger;change({trace_kind:"order",trace_id:id,trace_stage:["order","production","receipt"].includes(stage)?stage:"order",trace_summary:"",expand_chain:selectedGroup?.id||""});}} onBranch={id=>change({trace_kind:"shipment",trace_id:id,trace_stage:["dispatch","transport","destination"].includes(stage)?stage:"dispatch",trace_summary:"",expand_chain:selectedGroup?.id||""})}/>}
 {editor&&<OrderProgressDialog order={editor.order} catalog={catalog.value?.items||[]} returnFocus={focus.current||editor.trigger} close={()=>setEditor(undefined)} saved={()=>{setEditor(undefined);setRefresh(v=>v+1);}}/>}
 {arrival&&<ArrivalVerificationWindow item={arrival.item} canWrite={canWrite} refresh={refresh} returnFocus={focus.current||arrival.trigger} close={()=>{setArrival(undefined);setRefresh(v=>v+1);}} saved={()=>{setArrival(undefined);setRefresh(v=>v+1);}}/>}
 </div>;
}

function OverviewLeaveGuard({dirty,busy,unknown}:{dirty:boolean;busy:boolean;unknown:boolean}) {return useProductionLeave(dirty,busy,unknown).prompt;}
