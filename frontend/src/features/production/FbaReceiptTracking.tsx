import { businessStoreUrl } from "../../api/businessStore";
import { useCallback, useEffect, useState } from "react";
import { Button, Disclosure, FormField, Input, LinkButton, Pagination, SearchSelect, Select, StatusMessage, Table } from "../../design-system";
import { FbaFileUpload } from "./FbaFileUpload";
import { useCommand, useLoad } from "./useProductionApi";
import type { FbaBatch, FbaScope } from "./fbaTypes";
import type { OverviewGuard } from "./stockOverview";
import type { Sku } from "./types";
import styles from "./FbaReceiptTracking.module.css";

type Track={id:string;scope_id:string;revision:string;reference_number:string;confirmed_received_units:string|null;pending_review_units:string;sku_count:string;proof_stale?:boolean;pending_issue_rows?:string;sources?:{batch_id:string;issues:{source_row:string;seller_sku:string;message:string}[]}[]};
type Candidate={id:string;business_date:string;revision?:string;reason?:string;confirmed_units?:string;units?:string};
type Decision={mode:string;units:string;reason:string;basis_document_id?:string;basis_revision?:string;event_id?:string;same_entry_id?:string};
type Entry={id:string;sku_id:string;seller_sku:string;business_date:string;quality:string;units:string;processed_units:string;confirmed_units:string;source_kind:string;batch_id:string|null;source_row:string|null;evidence:string;balance_revision:string;candidate_count:string;reversed_by:string|null;reversal_of:string|null;proof_stale:boolean;ended?:boolean;decisions?:Decision[];coverage_candidates:Candidate[];same_candidates:Candidate[];event_candidates:Candidate[]};
export type TrackingDetail={tracking:Track;scope_revision:string;items:Entry[];page:number;page_size:number;total:number;inventory_delta:string;proof_stale:boolean;sku_totals:{sku_id:string;seller_sku:string;report_period_units:string|null;confirmed_received_units:string|null;pending_review_units:string}[]};
type BatchSummary=Pick<FbaBatch,"id"|"scope_id"|"revision"|"filename"|"source_kind">;
const idle:OverviewGuard={dirty:false,busy:false,unknown:false};
const qualityLabel:Record<string,string>={QUALIFIED:"合格",PENDING:"待检",DEFECTIVE:"不可售"};
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

export function FbaReceiptTracking({scope,catalog,batches,canWrite,refresh,onGuardChange,saved}:{scope:FbaScope;catalog:Sku[];batches:BatchSummary[];canWrite:boolean;refresh:number;onGuardChange?:(guard:OverviewGuard)=>void;saved:()=>void}){
  const [selected,setSelected]=useState("");const [revision,setRevision]=useState(0);const [reference,setReference]=useState("");const [reason,setReason]=useState("");
  const [page,setPage]=useState(1);const [tab,setTab]=useState<"records"|"manual"|"report">("records");const [entry,setEntry]=useState("");
  const [sku,setSku]=useState("");const [date,setDate]=useState(today);const [quantity,setQuantity]=useState("");const [quality,setQuality]=useState("QUALIFIED");const [correction,setCorrection]=useState("");
  const [mode,setMode]=useState("COVERED");const [target,setTarget]=useState("");const [included,setIncluded]=useState(false);const [distinct,setDistinct]=useState(false);
  const [report,setReport]=useState("");const [uploadGuard,setUploadGuard]=useState(idle);
  const uploadChanged=useCallback((guard:OverviewGuard)=>setUploadGuard(guard),[]);
  const list=useLoad<{items:Track[]}>(`/api/production/fba/receipt-tracking?scope_id=${scope.id}`,`${refresh}:${revision}`,true);
  const detail=useLoad<TrackingDetail>(`/api/production/fba/receipt-tracking?scope_id=${scope.id}&tracking_id=${selected}&page=${page}`,`${refresh}:${revision}`,!!selected,true,true);
  const command=useCommand<TrackingDetail>(value=>{setSelected(value.tracking.id);setRevision(n=>n+1);setReason("");setReference("");setSku("");setQuantity("");setEntry("");setTarget("");setIncluded(false);setDistinct(false);setTab("records");saved();},()=>{setRevision(n=>n+1);setIncluded(false);setDistinct(false);});
  const dirty=!!(reason||reference||quantity||sku||entry)||uploadGuard.dirty;
  useEffect(()=>{onGuardChange?.({dirty,busy:command.busy||uploadGuard.busy,unknown:command.unknown||uploadGuard.unknown});},[dirty,command.busy,command.unknown,uploadGuard,onGuardChange]);
  const locked=command.busy||command.unknown||uploadGuard.busy||uploadGuard.unknown;
  const loaded=detail.current&&detail.value?.tracking.id===selected?detail.value:undefined;
  const current=loaded?.items.find(row=>row.id===entry);
  const candidates=current?(mode==="COVERED"?current.coverage_candidates:mode==="SAME"?current.same_candidates:current.event_candidates):[];
  function submit(action:string,extra:Record<string,unknown>){
    if(!canWrite)return;
    return command.submit(`/api/production/fba/commands/receipt-track-${action}`,{scope_id:scope.id,...(selected?{tracking_id:selected,expected_revision:loaded?.tracking.revision}:{}),reason,...extra});
  }
  function importReport(batch:Pick<FbaBatch,"id"|"revision">){void submit("import",{batch_id:batch.id,expected_batch_revision:batch.revision,include_tracked_references:true,expected_tracking_revisions:Object.fromEntries((list.value?.items||[]).map(track=>[track.id,track.revision]))});}
  function review(row:Entry){setEntry(row.id);setQuantity((BigInt(row.units)<0n?-BigInt(row.units)-BigInt(row.processed_units):BigInt(row.units)-BigInt(row.processed_units)).toString());setTarget("");setMode("COVERED");setIncluded(false);setDistinct(false);setReason("");setCorrection("");}
  return <section className={styles.workspace} aria-label="历史货件跟踪">
    <div className={styles.heading}><h3>历史货件跟踪</h3><span>仅记录与核对，库存增减 0</span></div>
    {command.feedback}
    {list.error&&<StatusMessage kind="danger" title="货件读取未完成" action={<Button onClick={()=>setRevision(n=>n+1)}>重试</Button>}>{list.error}</StatusMessage>}
    <div className={styles.tracks}>{list.value?.items.map(track=><Button key={track.id} variant={selected===track.id?"primary":"secondary"} aria-pressed={selected===track.id} disabled={locked||dirty} onClick={()=>{setSelected(track.id);setPage(1);setTab("records");setEntry("");}}>{track.reference_number} · 已核实 {track.confirmed_received_units??"待核"} · 待核来源 {track.pending_review_units}{track.pending_issue_rows&&track.pending_issue_rows!=="0"?` · 另${track.pending_issue_rows}行待核`:""}</Button>)}</div>
    {canWrite&&!selected&&(list.value?.items.length??2)<2&&<div className={styles.form}>
      <FormField label="历史货件号"><Input value={reference} disabled={locked} onChange={e=>setReference(e.target.value)}/></FormField>
      <FormField label="跟踪依据"><Input value={reason} disabled={locked} onChange={e=>setReason(e.target.value)}/></FormField>
      <Button variant="primary" disabled={locked||!reference.trim()||!reason.trim()} onClick={()=>void submit("create",{reference_number:reference})}>添加历史货件</Button>
    </div>}
    {selected&&<>
      <div className={styles.actions}><Button variant="quiet" disabled={locked||dirty} onClick={()=>setSelected("")}>全部历史货件</Button>{canWrite&&<><Button variant="secondary" disabled={locked||dirty||!loaded} onClick={()=>setTab("manual")}>登记收货记录</Button><Button variant="secondary" disabled={locked||dirty||!loaded} onClick={()=>setTab("report")}>导入收货表</Button></>}</div>
      {detail.error&&<StatusMessage kind="danger" title="记录读取未完成" action={<Button onClick={()=>setRevision(n=>n+1)}>重新分析</Button>}>{detail.error}</StatusMessage>}
      {detail.loading&&<p role="status">正在读取本页记录…</p>}
      {loaded?.proof_stale&&<StatusMessage kind="warning" title="原盘点或接收依据已变化">原记录保留，请核对后撤销原确认；不再将原数量显示为已核实累计。</StatusMessage>}
      {loaded?.tracking.sources?.filter(source=>source.issues.length>0).map(source=><Disclosure key={source.batch_id}><summary>本货件另有 {source.issues.length} 行需核对</summary><ul>{source.issues.map(issue=><li key={issue.source_row}>第{issue.source_row}行 · {issue.seller_sku} · {issue.message}</li>)}</ul><LinkButton variant="quiet" reloadDocument to={businessStoreUrl(`/api/production/fba/batches/${source.batch_id}/export`)}>查看原报告核对明细</LinkButton></Disclosure>)}
      {tab==="manual"&&canWrite&&<div className={styles.form}>
        <FormField label="商品规格"><SearchSelect className={styles.select} value={sku} onValueChange={setSku} disabled={locked}><option value="">选择已确认规格</option>{catalog.map(item=><option key={item.sku_id} value={item.sku_id}>{item.code||item.label||item.sku_id}</option>)}</SearchSelect></FormField>
        <FormField label="实际接收日期"><Input type="date" value={date} onChange={e=>setDate(e.target.value)} disabled={locked}/></FormField>
        <FormField label="报告或实际记录数量"><Input inputMode="numeric" value={quantity} onChange={e=>setQuantity(e.target.value)} disabled={locked}/></FormField>
        <FormField label="库存状态"><Select value={quality} onChange={e=>setQuality(e.target.value)} disabled={locked}>{Object.entries(qualityLabel).map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></FormField>
        <FormField label="记录依据"><Input value={reason} onChange={e=>setReason(e.target.value)} disabled={locked}/></FormField>
        <Button variant="primary" disabled={!loaded||locked||!sku||!date||!quantity||!reason.trim()} onClick={()=>void submit("record",{sku_id:sku,business_date:date,units:quantity,quality})}>保存待核记录</Button>
        <Button variant="quiet" disabled={locked} onClick={()=>{setSku("");setQuantity("");setReason("");setTab("records");}}>取消填写</Button>
      </div>}
      {tab==="report"&&canWrite&&<div className={styles.form}>
        <FormField label="导入依据"><Input value={reason} onChange={e=>setReason(e.target.value)} disabled={locked}/></FormField>
        <FormField label="已有原始收货表"><Select value={report} onChange={e=>setReport(e.target.value)} disabled={locked}><option value="">选择已上传报告</option>{batches.filter(b=>b.scope_id===scope.id&&b.source_kind!=="MANUAL").map(b=><option key={b.id} value={b.id}>{b.filename}</option>)}</Select></FormField>
        <Button disabled={locked||!reason.trim()||!loaded||!report} onClick={()=>{const batch=batches.find(b=>b.id===report);if(batch)importReport(batch);}}>读取此货件记录</Button>
        <FbaFileUpload compact path={`/api/production/fba/uploads?scope_id=${scope.id}`} label="新收货表原件" disabled={command.busy||command.unknown||!reason.trim()||!loaded} onGuardChange={uploadChanged} saved={batch=>{if("rows" in batch)importReport(batch);}}/>
        <p>自动分组到已跟踪的两票货件，其他原行保留；导入不确认入库。</p><Button variant="quiet" disabled={locked} onClick={()=>{setUploadGuard(idle);setReason("");setReport("");setTab("records");}}>取消填写</Button>
      </div>}
      {loaded&&<>
        <div className={styles.scroll}><Table aria-label="历史货件逐SKU汇总"><caption>本页 SKU · 货件累计；待核来源量可重叠</caption><thead><tr><th>商品规格</th><th>报告原行量</th><th>已核实累计</th><th>待核来源量</th><th>已发／待收</th></tr></thead><tbody>{loaded.sku_totals.map(row=><tr key={row.sku_id}><th>{row.seller_sku}</th><td>{row.report_period_units??"见来源明细"}</td><td>{row.confirmed_received_units??"待核"}</td><td>{row.pending_review_units}</td><td>待补发运依据</td></tr>)}{!loaded.sku_totals.length&&<tr><td colSpan={5}>尚未登记接收记录</td></tr>}</tbody></Table></div>
        <div className={styles.scroll}><Table aria-label="历史货件收货记录"><thead><tr><th>日期／规格</th><th>原数量</th><th>已处理</th><th>本记录实收</th><th>来源及处理</th></tr></thead><tbody>{loaded.items.map(row=><tr key={row.id}><th>{row.business_date}<div>{row.seller_sku}</div><span>{qualityLabel[row.quality]}</span></th><td>{row.units}</td><td>{row.processed_units}</td><td>{row.proof_stale?"依据待核":row.confirmed_units}</td><td><div>{row.source_kind==="REPORT"?`原报告第${row.source_row}行`:row.source_kind==="REVERSAL"?"撤销记录":"手工记录"} · {row.evidence}</div>{!!row.decisions?.length&&<Disclosure><summary>核对依据</summary><ul>{row.decisions.map((decision,index)=><li key={index}>{({COVERED:"已计入盘点",EXISTING:"关联原接收",SAME:"同次收货资料"} as Record<string,string>)[decision.mode]||decision.mode} · {decision.units} 件 · {decision.reason}{decision.basis_document_id&&<div>盘点单 {decision.basis_document_id} · 修订 {decision.basis_revision}</div>}{decision.event_id&&<div>原接收事件 {decision.event_id}</div>}{decision.same_entry_id&&<div>原跟踪记录 {decision.same_entry_id}</div>}</li>)}</ul></Disclosure>}{row.batch_id&&<LinkButton variant="quiet" reloadDocument to={businessStoreUrl(`/api/production/fba/batches/${row.batch_id}/export`)}>导出原核对明细</LinkButton>}{row.candidate_count!=="0"&&row.confirmed_units==="0"&&<p>有同日同SKU候选，请核对是否同次。</p>}{row.reversed_by||row.ended?<span>已撤销</span>:row.reversal_of?<span>库存未变</span>:canWrite&&<div className={styles.actions}><Button variant="quiet" disabled={locked||!!entry||tab!=="records"||dirty||BigInt(row.processed_units)>= (BigInt(row.units)<0n?-BigInt(row.units):BigInt(row.units))} onClick={()=>review(row)}>核对记录</Button>{row.processed_units!=="0"&&<Button variant="quiet" disabled={locked||!!entry||tab!=="records"||dirty} onClick={()=>{setEntry(row.id);setMode("REVERSE");setQuantity("");setReason("");}}>撤销确认</Button>}</div>}</td></tr>)}</tbody></Table></div>
        {loaded.total>loaded.page_size&&<Pagination page={loaded.page} totalItems={loaded.total} totalPages={Math.ceil(loaded.total/loaded.page_size)} itemLabel="记录" loading={locked||!detail.current} onPageChange={value=>{if(!dirty)setPage(value);}}/>}
      </>}
      {current&&canWrite&&<section className={styles.form} aria-label="核对历史收货记录">
        <h4>{current.seller_sku} · {current.business_date}</h4>
        {mode!=="REVERSE"&&<><FormField label="本次处理数量"><Input value={quantity} onChange={e=>setQuantity(e.target.value)} disabled={locked} inputMode="numeric"/></FormField>
        <FormField label="处理方式"><Select value={mode} onChange={e=>{setMode(e.target.value);setTarget("");setIncluded(false);}} disabled={locked}><option value="COVERED">已计入盘点，不增加库存</option><option value="EXISTING">关联原已入账接收</option><option value="SAME">同一次收货的报告，不重复累计</option></Select></FormField>
        <FormField label={mode==="COVERED"?"实际盘点依据":mode==="SAME"?"原已核实收货":"原接收事件"}><SearchSelect className={styles.select} value={target} onValueChange={setTarget} disabled={locked}><option value="">选择相符依据</option>{candidates.map(value=><option key={value.id} value={value.id}>{value.business_date} · {value.reason||`${value.confirmed_units??value.units}件`}</option>)}</SearchSelect></FormField>
        {mode==="COVERED"&&<label><input type="checkbox" checked={included} onChange={e=>setIncluded(e.target.checked)} disabled={locked}/>已核实本次数量包含在所选盘点中</label>}
        {mode!=="SAME"&&current.candidate_count!=="0"&&current.confirmed_units==="0"&&<label><input type="checkbox" checked={distinct} onChange={e=>setDistinct(e.target.checked)} disabled={locked}/>{BigInt(current.units)<0n?"已核实为另一次更正，并在依据中说明":"已核实为不同次收货，并在依据中说明"}</label>}
        {BigInt(current.units)<0n&&mode!=="SAME"&&<FormField label="原正向收货"><SearchSelect className={styles.select} value={correction} onValueChange={setCorrection} disabled={locked}><option value="">选择原收货</option>{current.same_candidates.filter(v=>BigInt(v.confirmed_units||"0")>0n).map(v=><option key={v.id} value={v.id}>{v.business_date} · {v.confirmed_units}件</option>)}</SearchSelect></FormField>}</>}
        {mode==="REVERSE"&&<FormField label="撤销日期"><Input type="date" value={date} disabled={locked} onChange={e=>setDate(e.target.value)}/></FormField>}
        <FormField label="处理依据"><Input value={reason} disabled={locked} onChange={e=>setReason(e.target.value)}/></FormField>
        <p>本次库存增减 0。需要新增入库时，请使用正常收货入口。</p>
        <div className={styles.actions}><Button variant="primary" disabled={locked||!reason.trim()||(mode!=="REVERSE"&&(!target||!quantity||mode==="COVERED"&&!included))} onClick={()=>{
          if(!loaded)return;
          if(mode==="REVERSE")void submit("reverse",{entry_id:current.id,business_date:date});
          else void submit("review",{entry_id:current.id,units:quantity,mode,expected_scope_revision:loaded.scope_revision,expected_balance_revision:current.balance_revision,included_confirmed:included,distinct_occurrence_confirmed:distinct,...(mode==="COVERED"?{basis_document_id:target,expected_basis_revision:candidates.find(v=>v.id===target)?.revision}:mode==="SAME"?{same_entry_id:target}:{event_id:target}),...(correction?{correction_of:correction}:{})});
        }}>{mode==="REVERSE"?"确认撤销，库存不变":"确认所选数量，库存不变"}</Button><Button disabled={locked} onClick={()=>{setEntry("");setQuantity("");setReason("");setTarget("");}}>保留待核</Button></div>
      </section>}
    </>}
  </section>;
}
