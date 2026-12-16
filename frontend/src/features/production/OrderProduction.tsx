import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ApiRequestError, requestApi, writeApi } from "../../api/client";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { Button, Dialog, Disclosure, FormField, Input, LinkButton, Pagination, StatusMessage, Table } from "../../design-system";
import { useLoad, useRefreshOnReturn } from "./useProductionApi";
import { useProductionLeave } from "./useProductionLeave";
import { useBusinessToday } from "./workbenchDate";
import { ProductionConfirmDialog } from "./ProductionConfirmDialog";
import { progressNumber } from "./orderProgress";
import { units } from "./types";
import styles from "./OrderProduction.module.css";

export type ProductionPendingLine={order_id:string;order_line_id:string;sku_id:string;sku_label:string;order_number:string;order_revision:string;produced_units:string|null;received_units:string;production_direct_units:string;production_unreceived_units:string|null;tracking_state:string;production_completion_state:string};
export type ProductionPendingPage={summary:{order_count:string;line_count:string;pending_units:string;review_line_count:string};items:ProductionPendingLine[];page:number;page_size:number;total:number};
const endpoint="/api/production/order-production";
function range(search:URLSearchParams){const q=new URLSearchParams();for(const field of ["factory","q","from","to"]){const value=search.get(field);if(value)q.set(field,value);}return q;}
function label(line:ProductionPendingLine){return `${line.order_number} · ${line.sku_label}`;}
function amount(value:string|null){return value==null?"待核":units(value);}
export function ProductionReceiptPending({search,canWrite,refresh,saved}:{search:URLSearchParams;canWrite:boolean;refresh:number;saved?:()=>void}){
  const [withdrawal,setWithdrawal]=useState(false);const withdrawalTrigger=useRef<HTMLButtonElement|null>(null);
  const [expanded,setExpanded]=useState(false);const [view,setView]=useState<"pending"|"review">("pending");const [page,setPage]=useState(1);const [returned,setReturned]=useState(0);
  const trigger=useRef<HTMLButtonElement>(null);const location=useLocation();
  useRefreshOnReturn(()=>setReturned(v=>v+1));
  const query=range(search);query.set("view",view);query.set("page",String(expanded?page:1));query.set("page_size",expanded?"50":"5");
  const data=useLoad<ProductionPendingPage>(`${endpoint}/receipt-pending?${query}`,`${refresh}:${returned}`,true,true);
  const rows=<Table aria-label="订单产品待入库"><thead><tr><th>生产订单 / 产品</th><th>待入库</th><th>生产状态</th><th>操作</th></tr></thead><tbody>{data.value?.items.map(line=>{
    const params=new URLSearchParams(search);params.set("tab",view==="pending"?"receive":"progress");params.set("line",line.order_line_id);params.delete("new");params.delete("edit");params.set("return_to",location.pathname+location.search);
    if(view==="pending")params.set("operation","guided");else params.delete("operation");
    return <tr key={line.order_line_id}><th scope="row"><strong>{line.order_number}</strong><small>{line.sku_label}</small></th><td data-label="待入库">{amount(line.production_unreceived_units)}</td><td data-label="生产状态">{line.production_completion_state==="COMPLETED"?"已完成":"进行中"}{line.tracking_state==="CLOSED"&&<small>跟进已关闭</small>}</td><td><LinkButton variant="quiet" to={`/production/orders/${line.order_id}?${params}`}>{view==="pending"&&canWrite?"登记入库":"查看核对"}</LinkButton></td></tr>;
  })}</tbody></Table>;
  return <section className={styles.card} aria-label="待入库卡片"><div className={styles.header}><h2>待入库</h2>{data.value&&<p aria-live="polite">{data.value.summary.order_count}张订单 · {data.value.summary.line_count}个规格 · {units(data.value.summary.pending_units)}件</p>}<Button ref={trigger} variant="quiet" onClick={()=>{setView("pending");setPage(1);setExpanded(true);}}>查看全部</Button>{canWrite&&<Button ref={withdrawalTrigger} variant="quiet" onClick={()=>setWithdrawal(true)}>批量撤回误报</Button>}{data.value&&BigInt(data.value.summary.review_line_count)>0n&&<Button variant="quiet" onClick={()=>{setView("review");setPage(1);setExpanded(true);}}>{data.value.summary.review_line_count}项数量待核</Button>}</div>
    {(search.get("factory")||search.get("q"))&&<p className={styles.muted}>按当前工厂和搜索范围；包含进行中与已完成生产。</p>}
    {data.error&&<StatusMessage kind="warning" title="待入库读取失败" action={<Button onClick={()=>setReturned(v=>v+1)}>重试</Button>}>{data.error}</StatusMessage>}
    {data.loading&&!data.value?<p role="status">正在读取待入库…</p>:!expanded&&data.value&&(data.value.items.length?rows:<p>暂无待入库产品</p>)}
    {expanded&&<Dialog open title={view==="pending"?"全部待入库产品":"待入库数量核对"} size="large" onOpenChange={open=>{setExpanded(open);if(!open){setView("pending");setPage(1);}}} returnFocusTarget={trigger}>
      {data.loading&&<p role="status">正在更新…</p>}{data.error&&<StatusMessage kind="warning" title="数据尚未更新">请关闭后重试。</StatusMessage>}{data.value&&(data.value.items.length?rows:<p>暂无匹配产品</p>)}
      {data.value&&<Pagination page={page} totalItems={data.value.total} totalPages={Math.max(1,Math.ceil(data.value.total/50))} onPageChange={setPage}/>}
    </Dialog>}
    {withdrawal&&<ProductionCorrectionDialog intent="WITHDRAW_MISREPORT" search={search} returnFocus={withdrawalTrigger.current} close={()=>setWithdrawal(false)} saved={()=>{setReturned(v=>v+1);saved?.();}}/>}
  </section>;
}

type CorrectionIntent="CORRECTION"|"WITHDRAW_MISREPORT";
type Target={order_id:string;expected_revision:string;lines:{order_line_id:string;sku_id:string;produced_units?:string;withdraw_units?:string;reason?:string}[];preview_hash?:string};
type ReviewLine={order_line_id:string;sku_label:string;before_produced_units:string|null;after_produced_units:string;before_unreceived_units:string|null;after_unreceived_units:string;withdraw_units?:string;reason?:string};
type ReviewGroup={order_id:string;order_number?:string;status:string;preview_hash?:string;current_revision?:string;current_lines?:(Partial<ProductionPendingLine>&{id:string;sku_id:string})[];lines?:ReviewLine[];issue?:{message:string;code:string}};
type Preview={groups:ReviewGroup[]};
type BatchResult={operation_token:string;status:"RUNNING"|"PARTIAL"|"COMPLETED";groups:(ReviewGroup&{revision?:string})[]};
type BatchBody={intent?:CorrectionIntent;effective_date:string;reason:string;orders:Target[];operation_token?:string};
function available(line:ProductionPendingLine){const p=line.production_unreceived_units;return line.produced_units!==null&&p!==null&&/^[0-9]+$/.test(p)?BigInt(p):null;}
export function ProductionCorrectionDialog({search,returnFocus,close,saved,intent="CORRECTION"}:{search:URLSearchParams;returnFocus:HTMLElement|null;close:()=>void;saved:()=>void;intent?:CorrectionIntent}){
  const withdrawal=intent==="WITHDRAW_MISREPORT",action=withdrawal?"撤回":"更正";
  const {generation}=useAuthzGeneration();const auth=useRef(generation);auth.current=generation;const mounted=useRef(true);const returnTarget=useRef(returnFocus);
  const [page,setPage]=useState(1),[query,setQuery]=useState(search.get("q")||""),[applied,setApplied]=useState(query),[refresh,setRefresh]=useState(0);
  const [selected,setSelected]=useState<Record<string,ProductionPendingLine>>({}),[values,setValues]=useState<Record<string,string>>({}),[onlySelected,setOnlySelected]=useState(false);
  const [notes,setNotes]=useState<Record<string,string>>({}),[bulk,setBulk]=useState(""),[paste,setPaste]=useState(""),[zero,setZero]=useState(false),[replacement,setReplacement]=useState<Record<string,string>>();
  const today=useBusinessToday();const [date,setDate]=useState(today),[reason,setReason]=useState(""),[error,setError]=useState(""),[preview,setPreview]=useState<Preview>(),[result,setResult]=useState<BatchResult>();
  const [busy,setBusy]=useState(false),[unknown,setUnknown]=useState(false),[discard,setDiscard]=useState(false);const pending=useRef<{body:BatchBody;key:string}|undefined>(undefined);const previewTarget=useRef<HTMLElement|null>(null);
  const leave=useProductionLeave(Object.keys(selected).length>0||!!reason||!!bulk||!!paste,busy,unknown);
  const locked=busy||unknown||result?.status==="RUNNING";
  const q=range(search);q.set("q",applied);q.set("view",withdrawal?"pending":"all");q.set("page",String(page));q.set("page_size","50");
  const data=useLoad<ProductionPendingPage>(`${endpoint}/receipt-pending?${q}`,refresh);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{if(preview){previewTarget.current?.focus();previewTarget.current?.scrollIntoView?.({block:"start"});}},[preview]);
  const rows=onlySelected?Object.values(selected):(data.value?.items||[]).map(line=>selected[line.order_line_id]||line);
  function valid(value:string){return progressNumber(value)&&(!withdrawal||BigInt(value)>0n);}
  function rowError(line:ProductionPendingLine,value:string){
    if(!value)return undefined;if(!valid(value))return withdrawal?"请填写大于0的整数":"请填写有效累计数量";
    if(withdrawal){const limit=available(line);if(limit===null)return "数量待核，不能自动撤回";if(BigInt(value)>limit)return `最多可撤回${units(limit.toString())}件`;}
    return undefined;
  }
  function eligible(line:ProductionPendingLine){return line.tracking_state==="OPEN"&&(!withdrawal||(available(line)??0n)>0n);}
  function changed(){setPreview(undefined);setResult(undefined);setError("");}
  function setValue(id:string,value:string){setValues(v=>({...v,[id]:value}));changed();}
  function fill(next:Record<string,string>){if(Object.keys(next).some(id=>values[id]!==undefined&&values[id]!==""&&values[id]!==next[id]))setReplacement(next);else{setValues(v=>({...v,...next}));changed();}}
  function fillAll(){fill(Object.fromEntries(Object.values(selected).filter(eligible).map(line=>[line.order_line_id,available(line)!.toString()])));}
  function body():BatchBody{
    const groups=new Map<string,Target>();for(const line of Object.values(selected)){
      const value=values[line.order_line_id];if(value===undefined||value==="")continue;
      if(!valid(value))throw Error(`${label(line)}：${withdrawal?"请填写大于0的撤回整数":"请填写有效累计数量"}。`);
      const order=groups.get(line.order_id)||{order_id:line.order_id,expected_revision:line.order_revision,lines:[]};
      if(order.expected_revision!==line.order_revision)throw Error(`${line.order_number}存在不同读取版本，请重新选择本订单产品。`);
      order.lines.push({order_line_id:line.order_line_id,sku_id:line.sku_id,...(withdrawal?{withdraw_units:value}:{produced_units:value}),...(notes[line.order_line_id]?.trim()?{reason:notes[line.order_line_id]!.trim()}:{})});groups.set(line.order_id,order);
    }
    if(!groups.size)throw Error(`请选择并填写需要${action}的产品，空白不修改。`);
    if(groups.size>50||[...groups.values()].reduce((n,o)=>n+o.lines.length,0)>500)throw Error("一次最多50张订单、500项产品，请分批核对。");
    if(!date||!reason.trim())throw Error("请填写更正日期和原因。");
    return {...(withdrawal?{intent}:{}),effective_date:date,reason:reason.trim(),orders:[...groups.values()]};
  }
  async function analyze(rebase=false){setBusy(true);setError("");const start=auth.current;try{
    const payload=body();const value=await writeApi<Preview>(`${endpoint}/corrections/preview`,{body:payload,idempotent:false});
    if(mounted.current&&auth.current===start){
      if(rebase){setSelected(previous=>{const next={...previous};for(const group of value.groups)for(const line of group.current_lines||[]){const old=next[line.id];if(old&&old.sku_id===line.sku_id)next[line.id]={...old,...line,order_line_id:line.id,order_revision:group.current_revision||old.order_revision};}return next;});setPreview(undefined);setError(withdrawal?"所选来源已刷新，原撤回数量及原因已保留，请再次核对数量变化。":"所选来源已刷新，原累计输入及原因已保留，请再次核对数量变化。");}
      else setPreview(value);setResult(undefined);
    }
  }catch(e){if(mounted.current&&auth.current===start)setError(e instanceof Error?e.message:"核对失败。");}finally{if(mounted.current&&auth.current===start)setBusy(false);}}
  async function run(queryResult=false){if(busy)return;const start=auth.current;setBusy(true);setError("");try{
    if(!pending.current){const payload=body();if(!preview)throw Error("请先核对数量变化。");const groups=new Map(preview.groups.map(g=>[g.order_id,g]));payload.orders=payload.orders.filter(o=>groups.get(o.order_id)?.status==="READY").map(o=>({...o,preview_hash:groups.get(o.order_id)?.preview_hash}));if(!payload.orders.length)throw Error(`没有可确认的${action}。`);const key=crypto.randomUUID();pending.current={key,body:{...payload,operation_token:key}};}
    const operation=pending.current;
    const value=queryResult?await requestApi<BatchResult>(`/api/production/commands/${operation.key}`):await writeApi<BatchResult>(`${endpoint}/corrections/confirm`,{body:operation.body,operationKey:operation.key});
    if(!mounted.current||auth.current!==start)return;
    setResult(value);setUnknown(value.status==="RUNNING");saved();
    if(value.status!=="RUNNING"){
      pending.current=undefined;const successful=new Set(value.groups.filter(g=>g.status==="APPLIED"||g.status==="NO_CHANGE").map(g=>g.order_id));
      setSelected(previous=>Object.fromEntries(Object.entries(previous).filter(([,l])=>!successful.has(l.order_id))));
      setValues(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>!successful.has(selected[id]?.order_id||""))));
      setNotes(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>!successful.has(selected[id]?.order_id||""))));
      if(!Object.values(selected).some(line=>!successful.has(line.order_id))){setReason("");setBulk("");setPaste("");}
      setPreview(undefined);setRefresh(v=>v+1);
    }
  }catch(e){if(!mounted.current||auth.current!==start)return;const uncertain=!!pending.current&&(queryResult||!(e instanceof ApiRequestError)||e.status>=500);setUnknown(uncertain);if(!uncertain)pending.current=undefined;setError(e instanceof Error?e.message:`${action}未完成。`);}finally{if(mounted.current&&auth.current===start)setBusy(false);}}
  function cancel(){if(locked)return;if(Object.keys(selected).length||reason||bulk||paste)setDiscard(true);else{leave.allowLeave();close();}}
  const orders=new Set(Object.values(selected).map(l=>l.order_id)),selectedCount=Object.keys(selected).length;
  const filled=Object.values(selected).filter(l=>!!values[l.order_line_id]),blank=selectedCount-filled.length;
  const total=filled.reduce((sum,l)=>sum+(valid(values[l.order_line_id]!)?BigInt(values[l.order_line_id]!):0n),0n);
  const ready=preview?.groups.filter(g=>g.status==="READY")||[];
  const readyUnits=ready.reduce((sum,g)=>sum+(g.lines||[]).reduce((n,l)=>n+BigInt(l.withdraw_units||"0"),0n),0n);
  return <Dialog open title={withdrawal?"批量撤回误报":"批量更正生产量"} description={withdrawal?"撤回误录的生产数量；已入库、已直发和生产完成状态保持。":"填写核实后的累计生产量；本操作不改变库存。"} size="large" contentClassName={styles.dialog} dismissDisabled={locked} closeOnOutsideClick={false} returnFocusTarget={returnTarget} onOpenChange={open=>{if(!open)cancel();}}>
    <fieldset disabled={locked} className={styles.fields}>
      <form className={styles.search} onSubmit={event=>{event.preventDefault();setApplied(query.trim());setPage(1);}}><FormField label="查找订单或产品"><Input type="search" aria-label="筛选更正订单或产品" placeholder="输入订单号、款号或规格" value={query} onChange={e=>setQuery(e.target.value)}/></FormField><Button type="submit">查找</Button><Button variant="quiet" onClick={()=>setOnlySelected(v=>!v)}>{onlySelected?"返回查询结果":`查看已选 ${orders.size}单 / ${selectedCount}项`}</Button></form>
      <div className={styles.selectionTools}><span aria-live="polite">已选 <strong>{orders.size}单 / {selectedCount}项</strong>{blank>0&&` · ${blank}项未填写，不处理`}</span><Button variant="quiet" disabled={onlySelected||!data.current} onClick={()=>{changed();setSelected(old=>({...old,...Object.fromEntries((data.value?.items||[]).filter(eligible).map(l=>[l.order_line_id,l]))}));}}>选择本页</Button>{withdrawal&&<Button variant="secondary" disabled={!selectedCount} onClick={fillAll}>将已选填为全部</Button>}</div>
      {data.error&&<StatusMessage kind="warning" title="产品读取失败" action={<Button onClick={()=>setRefresh(v=>v+1)}>重试</Button>}>{data.error}</StatusMessage>}
      {data.loading&&!onlySelected&&<p role="status">正在读取产品…</p>}
      {!withdrawal&&<Disclosure><summary>批量填写</summary><div className={styles.header}><FormField label="给已选填写累计数量"><Input inputMode="numeric" value={bulk} onChange={e=>setBulk(e.target.value)}/></FormField><Button disabled={!selectedCount||!progressNumber(bulk)||bulk==="0"&&!zero} onClick={()=>fill(Object.fromEntries(Object.keys(selected).map(id=>[id,bulk])))}>填入已选</Button></div><label><input type="checkbox" checked={zero} onChange={e=>setZero(e.target.checked)}/>已核实所选规格实际未生产（允许填0）</label><Button variant="quiet" disabled={!zero||!selectedCount} onClick={()=>fill(Object.fromEntries(Object.keys(selected).map(id=>[id,"0"])))}>将已选填为0</Button></Disclosure>}
      <div className={styles.tableRegion}><Table aria-label={withdrawal?"跨订单生产误报撤回":"跨订单生产累计更正"}><thead><tr><th>选择 / 订单产品</th><th>累计生产</th><th>已入库 / 已直发</th><th>{withdrawal?"可撤回待入库":"原待入库"}</th><th>{withdrawal?"本次撤回":"真实累计"}</th><th>{withdrawal?"撤后待入库":"更正后待入库"}</th></tr></thead><tbody>{rows.map(line=>{
        const id=line.order_line_id,value=values[id]||"",issue=rowError(line,value),limit=available(line);const after=value&&!issue?withdrawal?limit!-BigInt(value):BigInt(value)-BigInt(line.received_units)-BigInt(line.production_direct_units):null;
        return <tr key={id} data-selected={!!selected[id]}><th scope="row"><label><input type="checkbox" aria-label={`选择 ${label(line)}`} checked={!!selected[id]} disabled={!selected[id]&&(!eligible(line)||!data.current&&!onlySelected)} onChange={e=>{changed();setSelected(old=>{const next={...old};if(e.target.checked)next[id]=line;else delete next[id];return next;});}}/><span>{line.order_number}<small>{line.sku_label}</small>{line.production_completion_state==="COMPLETED"&&<small>生产已完成</small>}{!eligible(line)&&<small>{line.tracking_state!=="OPEN"?"跟进已关闭，请先核对或恢复":"数量待核或暂无可撤回量"}</small>}</span></label></th>
          <td data-label="累计生产">{amount(line.produced_units)}</td><td data-label="已入库 / 已直发"><span>入库 {units(line.received_units)}</span><small>直发 {units(line.production_direct_units)}</small></td><td data-label={withdrawal?"可撤回":"原待入库"}>{amount(line.production_unreceived_units)}</td>
          <td data-input data-label={withdrawal?"本次撤回":"真实累计"}><div className={styles.quantity}><Input aria-label={`${label(line)} ${withdrawal?"本次撤回":"真实累计"}`} inputMode="numeric" disabled={!selected[id]} value={value} onChange={e=>setValue(id,e.target.value)} aria-invalid={!!issue||undefined}/>{withdrawal&&<Button variant="quiet" aria-label={`${label(line)} 撤回全部`} disabled={!selected[id]||!eligible(line)} onClick={()=>fill({[id]:limit!.toString()})}>全部</Button>}</div>{issue&&<small className={styles.invalid}>{issue}</small>}</td>
          <td data-label={withdrawal?"撤后待入库":"更正后待入库"}>{after===null?"不修改":units(after.toString())}</td></tr>;
      })}{!rows.length&&!data.loading&&!data.error&&<tr><td colSpan={6}>暂无匹配产品</td></tr>}</tbody></Table></div>
      {!onlySelected&&data.value&&<Pagination page={page} totalItems={data.value.total} totalPages={Math.max(1,Math.ceil(data.value.total/50))} onPageChange={setPage}/>}
      <Disclosure><summary>{withdrawal?"粘贴撤回数量与逐产品说明":"粘贴数量与逐产品说明"}</summary><FormField label={`粘贴已选${withdrawal?"撤回":"累计"}数量（按已选顺序，每行一个）`}><textarea value={paste} onChange={e=>setPaste(e.target.value)}/></FormField><Button disabled={!paste.trim()||!selectedCount} onClick={()=>{const numbers=paste.trim().split(/\r?\n/).map(v=>v.trim()),ids=Object.keys(selected);if(numbers.length!==ids.length||numbers.some(v=>!valid(v))){setError(`粘贴行数须与已选规格数一致，每行一个${withdrawal?"正":"非负"}整数；请在查看已选中核对顺序。`);return;}fill(Object.fromEntries(ids.map((id,i)=>[id,numbers[i]!])));}}>核对并填入粘贴数量</Button>{!!selectedCount&&<Disclosure><summary>逐产品补充说明（可选）</summary>{Object.values(selected).map(line=><FormField key={line.order_line_id} label={label(line)}><Input aria-label={`${label(line)} 补充说明`} value={notes[line.order_line_id]||""} maxLength={500} onChange={e=>{setNotes(v=>({...v,[line.order_line_id]:e.target.value}));changed();}}/></FormField>)}</Disclosure>}</Disclosure>
      <div className={styles.reason}><FormField label="更正日期" required><Input type="date" value={date} onChange={e=>{setDate(e.target.value);changed();}}/></FormField><FormField label="更正原因" required><Input value={reason} maxLength={2000} placeholder={withdrawal?"例如：重复登记、数量录大或误选产品":"填写核对依据"} onChange={e=>{setReason(e.target.value);changed();}}/></FormField></div>
    </fieldset>
    <div className={styles.feedback}>
      {error&&<StatusMessage kind={unknown?"warning":"danger"} title={unknown?"保存结果待核实，已锁定当前输入":"操作未完成"}>{error}</StatusMessage>}
      {preview&&<section ref={previewTarget} tabIndex={-1} aria-label="生产更正预览"><h3>核对{action}结果 · 库存增减0</h3>{preview.groups.map(g=><div key={g.order_id} className={styles.reviewGroup}><strong>{g.order_number||`订单${g.order_id}`} · {g.status==="READY"?`可${action}`:g.status==="NO_CHANGE"?"无需变更":"需核对"}</strong>{g.issue&&<p>{g.issue.message}</p>}{g.lines?.map(l=><p key={l.order_line_id}>{l.sku_label}：生产 {amount(l.before_produced_units)} → {units(l.after_produced_units)}{l.withdraw_units&&`，本次撤回 ${units(l.withdraw_units)}件`}，待入库 {amount(l.before_unreceived_units)} → {units(l.after_unreceived_units)}{l.reason&&` · ${l.reason}`}</p>)}</div>)}</section>}
      {result&&<StatusMessage kind={result.status==="COMPLETED"&&!selectedCount?"success":"warning"} title={result.status==="RUNNING"?"原操作尚未处理完":result.status==="PARTIAL"?"部分订单需核对":selectedCount?`已完成本次${action}，剩余${selectedCount}项未处理`:`本批${action}已完成`}>{result.groups.map(g=><p key={g.order_id}>订单{g.order_id}：{g.status==="APPLIED"?`已${action}`:g.status==="NO_CHANGE"?"无需变更":g.status==="NOT_PROCESSED"?"未处理":g.issue?.message||"需核对"}</p>)}</StatusMessage>}
    </div>
    <footer className={styles.footer}><span>{withdrawal?`本次填写撤回 ${units(total.toString())}件`:`已填写 ${filled.length}项`}<small>库存增减0{blank>0&&` · ${blank}项未填写不处理`}</small></span><div><Button variant="quiet" disabled={locked} onClick={cancel}>关闭</Button>{unknown?<><Button disabled={busy} onClick={()=>void run(true)}>查询原操作结果</Button><Button disabled={busy} onClick={()=>void run()}>重发原操作</Button></>:<><Button variant="quiet" disabled={busy||!selectedCount} onClick={()=>void analyze(true)}>刷新所选依据</Button><Button variant={preview?"secondary":"primary"} disabled={busy||!selectedCount} onClick={()=>void analyze()}>{withdrawal?"核对撤回结果":"核对数量变化"}</Button>{preview&&<Button variant="primary" disabled={busy||!ready.length} onClick={()=>void run()}>{withdrawal?`确认撤回${units(readyUnits.toString())}件`:`确认更正${ready.length}张订单`}</Button>}</>}</div></footer>
    <ProductionConfirmDialog open={!!replacement} onOpenChange={open=>{if(!open)setReplacement(undefined);}} title={`覆盖已填写的${withdrawal?"撤回":"累计"}数量？`}><Button onClick={()=>setReplacement(undefined)}>取消</Button><Button onClick={()=>{setValues(v=>({...v,...replacement}));setReplacement(undefined);changed();}}>确认覆盖已选</Button></ProductionConfirmDialog>
    <ProductionConfirmDialog open={discard} onOpenChange={setDiscard} title="放弃未保存的更正？"><Button onClick={()=>setDiscard(false)}>继续填写</Button><Button variant="danger" onClick={()=>{leave.allowLeave();close();}}>放弃修改</Button></ProductionConfirmDialog>{leave.prompt}
  </Dialog>;
}
