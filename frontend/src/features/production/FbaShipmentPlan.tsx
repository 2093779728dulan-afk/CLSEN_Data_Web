import { useEffect, useState } from "react";
import { Button, FormField, Input, SearchSelect, StatusMessage, Table } from "../../design-system";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { useCommand, useLoad } from "./useProductionApi";
import type { OverviewGuard } from "./stockOverview";
import { units } from "./types";
import styles from "./FbaShipmentPlan.module.css";

type Binding = { id:string;sku_id:string;sku_label:string;carton_id:string;order_number:string|null;units:string;assigned_units:string };
type Plan = {shipment_id:string;shipment_revision:string;scope_id:string;references:{id:string;reference_number:string;revision:string}[];bindings:Binding[];lines:{reference_id:string;binding_id:string;units:string}[];transport:{carrier:string;tracking_number:string}|null};
export function FbaShipmentPlan({shipmentId,canWrite,onSaved,onGuardChange,onReviewSources}:{shipmentId:string;canWrite:boolean;onSaved?:()=>void;onGuardChange:(guard:OverviewGuard)=>void;onReviewSources?:(trigger:HTMLButtonElement)=>void}){
 const [refresh,setRefresh]=useState(0),[selected,setSelected]=useState(""),[number,setNumber]=useState("");
 const [editing,setEditing]=useState<{revision:string;shipmentRevision:string;quantities:Record<string,string>}|null>(null),[reason,setReason]=useState("");
 const { registerSensitivePurge } = useAuthzGeneration();
 useEffect(()=>registerSensitivePurge(()=>{setEditing(null);setNumber("");setReason("");setSelected("");}),[registerSensitivePurge]);
 const read=useLoad<Plan>(`/api/production/inventory/warehouse-transit?projection=dispatch-plan&shipment_id=${shipmentId}`,refresh,true,true);
 const saved=()=>{setEditing(null);setNumber("");setReason("");setRefresh(value=>value+1);onSaved?.();};
 const referenceCommand=useCommand<Plan>(result=>{setSelected(result.references.find(item=>item.reference_number===number.trim())?.id||selected);saved();}),planCommand=useCommand<Plan>(saved);
 const value=read.value,reference=value?.references.find(item=>item.id===selected)||value?.references[0];
 const savedQuantities:Record<string,string>=Object.fromEntries((value?.lines||[]).filter(line=>line.reference_id===reference?.id).map(line=>[line.binding_id,line.units]));
 const quantities=editing?.quantities||savedQuantities;
 const dirty=editing!==null||number.trim()!==""||reason.trim()!=="";
 const busy=referenceCommand.busy||planCommand.busy,unknown=referenceCommand.unknown||planCommand.unknown;
 const locked=!canWrite||busy||unknown||!read.current;
 useEffect(()=>{onGuardChange({dirty,busy,unknown});},[dirty,busy,unknown,onGuardChange]);
 useEffect(()=>()=>onGuardChange({dirty:false,busy:false,unknown:false}),[onGuardChange]);
 if(!value)return <StatusMessage kind={read.error?"danger":"info"} title={read.error||"正在读取FBA货件资料"} action={read.error?<Button onClick={()=>setRefresh(v=>v+1)}>重试</Button>:undefined}/>;
 if(!value.bindings.length)return <section className={styles.plan} aria-label="FBA货件资料"><h3>FBA货件</h3><StatusMessage kind="warning" title="请先核对本批商品来源" action={canWrite&&onReviewSources?<Button disabled={locked||dirty} onClick={event=>onReviewSources(event.currentTarget)}>核对商品来源</Button>:undefined}/>{dirty&&<Button disabled={busy||unknown} onClick={()=>{setEditing(null);setNumber("");setReason("");}}>放弃修改</Button>}</section>;
 const scope={scope_id:value.scope_id,shipment_id:shipmentId,expected_shipment_revision:value.shipment_revision};
 const edit=(next:Record<string,string>)=>setEditing(previous=>({revision:previous?.revision||reference?.revision||"0",shipmentRevision:previous?.shipmentRevision||value.shipment_revision,quantities:next}));
 const remaining=(binding:Binding)=>BigInt(binding.units)-BigInt(binding.assigned_units)+BigInt(savedQuantities[binding.id]||"0");
 return <section className={styles.plan} aria-label="FBA货件资料">
  <h3>FBA货件</h3>
  {read.error&&<StatusMessage kind="danger" title="读取未完成，输入已保留">{read.error}</StatusMessage>}
  <div className={styles.fields}>
   {!!value.references.length&&<FormField label="当前货件"><SearchSelect aria-label="当前FBA货件" value={reference?.id||""} disabled={locked||dirty} onValueChange={id=>{setSelected(id);setEditing(null);}}>{value.references.map(item=><option key={item.id} value={item.id}>{item.reference_number}</option>)}</SearchSelect></FormField>}
   {canWrite&&<><FormField label={value.references.length?"新增FBA货件号":"FBA货件号"}><Input aria-label="FBA货件号" disabled={locked||editing!==null} value={number} onChange={event=>setNumber(event.target.value)}/></FormField>
   <div className={styles.actions}>{value.transport?.tracking_number&&number!==value.transport.tracking_number&&<Button variant="quiet" disabled={locked||editing!==null} onClick={()=>setNumber(value.transport!.tracking_number)}>使用已填号码</Button>}<Button variant="secondary" disabled={locked||!number.trim()||!value.bindings.length||editing!==null} onClick={()=>referenceCommand.submit("/api/production/fba/commands/references",{...scope,response_projection:"dispatch-plan",reference_id:number,reason:"人工核对本批FBA货件号"})}>保存货件号</Button></div></>}
  </div>
  {referenceCommand.feedback}{planCommand.feedback}{(referenceCommand.errorCode||planCommand.errorCode)&&!unknown&&<Button variant="quiet" disabled={busy} onClick={()=>setRefresh(v=>v+1)}>重新读取资料，保留输入</Button>}
  {reference&&<>
   <div className={styles.actions}><strong>{reference.reference_number} · 发运明细</strong>{canWrite&&<Button variant="quiet" disabled={locked||number.trim()!==""} onClick={()=>edit(Object.fromEntries(value.bindings.map(binding=>[binding.id,remaining(binding).toString()])))}>填入可分配数量</Button>}</div>
   <Table aria-label="FBA货件发运分配"><thead><tr><th>商品 / 原箱</th><th>来源订单</th><th>可分配</th><th>本票发运</th></tr></thead><tbody>{value.bindings.map(binding=><tr key={binding.id}><th scope="row">{binding.sku_label}<small title={binding.carton_id}>{binding.carton_id?`原箱 ${binding.carton_id.slice(0,8)}`:"未装箱来源"}</small></th><td>{binding.order_number||"待关联"}</td><td>{units(remaining(binding).toString())}</td><td><Input aria-label={`${binding.sku_label} 来源${binding.id} 本票发运`} inputMode="numeric" disabled={locked||number.trim()!==""} value={quantities[binding.id]||""} onChange={event=>edit({...quantities,[binding.id]:event.target.value})}/></td></tr>)}</tbody></Table>
   {canWrite&&<><FormField label="核对依据"><Input disabled={locked} value={reason} onChange={event=>setReason(event.target.value)} placeholder="装箱单、发运清单或更正原因"/></FormField><div className={styles.actions}><span>合计 {Object.values(quantities).filter(value=>/^[0-9]+$/.test(value)).reduce((sum,value)=>sum+BigInt(value),0n).toString()} 件</span><Button variant="primary" disabled={locked||editing===null||!reason.trim()||number.trim()!==""||Object.values(quantities).some(value=>value!==""&&!/^[0-9]+$/.test(value))} onClick={()=>planCommand.submit("/api/production/fba/commands/dispatch-plan",{...scope,expected_shipment_revision:editing?.shipmentRevision||value.shipment_revision,reference_link_id:reference.id,expected_revision:editing?.revision||reference.revision,reason,lines:Object.entries(quantities).filter(([,value])=>/^[0-9]+$/.test(value)&&BigInt(value)>0n).map(([binding_id,value])=>({binding_id,units:BigInt(value).toString()}))})}>保存发运分配</Button>{dirty&&<Button variant="quiet" disabled={busy||unknown} onClick={()=>{setEditing(null);setNumber("");setReason("");}}>放弃修改</Button>}</div></>}
  </>}
 </section>;
}
