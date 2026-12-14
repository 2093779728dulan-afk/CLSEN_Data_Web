import { useEffect, useRef, useState, type Ref, type RefObject } from "react";
import { Check, RotateCcw } from "lucide-react";
import { Button, Dialog, FormField, Menu, StatusMessage } from "../../design-system";
import type { MenuItem } from "../../design-system/Menu";
import type { Document } from "./types";
import { units } from "./types";
import { useCommand } from "./useProductionApi";
import { useProductionLeave } from "./useProductionLeave";
import { ProductionConfirmDialog } from "./ProductionConfirmDialog";
import styles from "./OrderCompletionAction.module.css";

type Props = {
  menu?: { items: MenuItem[]; label: string; triggerRef: Ref<HTMLButtonElement> };
  order: Document; canWrite: boolean; blocked?: boolean; onGuardChange?: (id:string,busy:boolean,unknown:boolean)=>void; saved: (result: Document) => void; reload: () => void;
};
export function OrderCompletionAction({ order, canWrite, blocked = false, saved, reload, onGuardChange, menu }: Props) {
  const [action,setAction]=useState<"complete-production"|"reopen-production">();
  const trigger=useRef<HTMLElement|null>(null);
  const supported=order.status==="CONFIRMED"&&order.production_completion_state!==undefined;
  const completed=order.production_completion_state==="COMPLETED";
  if(!supported&&!menu)return null;
  const open=()=>{trigger.current=document.activeElement as HTMLElement;setAction(completed?"reopen-production":"complete-production");};
  return <div className={styles.completion}>
    {menu?<Menu triggerText="更多" label={menu.label} triggerRef={menu.triggerRef} items={[
      ...menu.items,
      ...(supported&&canWrite?[{id:"completion",label:completed?"恢复进行中":"确认完成",disabled:blocked,onSelect:open}]:[]),
    ]}/>:<div className={styles.action}>{completed?<><span className={styles.done}><Check size={14}/>已完成</span>{canWrite&&<Button variant="quiet" icon={<RotateCcw size={14}/>} aria-label="恢复进行中" title="恢复进行中" disabled={blocked} onClick={open}/>}</>:canWrite?<Button variant="secondary" icon={<Check size={14}/>} disabled={blocked} onClick={open}>确认完成</Button>:<span>进行中</span>}</div>}
    {action&&<CompletionDialog order={order} action={action} blocked={blocked} saved={saved} reload={reload} onGuardChange={onGuardChange} returnFocus={trigger.current} close={()=>setAction(undefined)}/>}
  </div>;
}
function CompletionDialog({order,action,blocked,saved,reload,onGuardChange,close,returnFocus}:Pick<Props,"order"|"saved"|"reload"|"onGuardChange"|"blocked">&{action:string;close:()=>void;returnFocus:HTMLElement|null}){
  const [reason,setReason]=useState("");const [discard,setDiscard]=useState(false);
  const command=useCommand<Document>(result=>{leave.allowLeave();saved(result);close();});
  const allow=useRef<(()=>void)|undefined>(undefined);
  const leave={allowLeave:()=>allow.current?.()};
  const locked=command.busy||command.unknown;
  useEffect(()=>{onGuardChange?.(order.id,locked||!!reason,command.unknown);return()=>onGuardChange?.(order.id,false,false);},[onGuardChange,order.id,locked,reason,command.unknown]);
  const completing=action==="complete-production";
  const shortfall=!order.lines?.length||order.lines.some(l=>l.produced_units==null||BigInt(l.produced_units)<BigInt(l.planned_production_units??l.expected_units));
  function cancel(){if(locked)return;if(reason)setDiscard(true);else{leave.allowLeave();close();}}
  return <Dialog open title={completing?"确认生产完成":"恢复生产跟进"} onOpenChange={open=>{if(!open)cancel();}} returnFocusTarget={useRef(returnFocus)} dismissDisabled={locked} closeOnOutsideClick={false}>
    <p>{completing?"确认本单不再继续生产。已生产但未入库的产品仍可办理入库，原数量和需求差额保留。":"恢复后可继续登记新的生产数量，已入库记录保持。"}</p>
    {completing&&shortfall&&<StatusMessage kind="info" title="本单有未达计划或未登记数量">允许结束生产，请说明原因；未登记数量仍保留待核。</StatusMessage>}
    {completing&&<ul>{order.lines?.map(l=><li key={l.id}>{l.sku_label}：计划{units(l.planned_production_units??l.expected_units)}，已生产{l.produced_units==null?"待核":units(l.produced_units)}</li>)}</ul>}
    <FormField label="结束 / 恢复原因" required={completing&&shortfall}><textarea aria-label="结束 / 恢复原因" value={reason} maxLength={2000} disabled={locked} onChange={e=>setReason(e.target.value)}/></FormField>
    {command.feedback}{command.errorCode&&<Button variant="quiet" disabled={locked} onClick={reload}>重新读取订单</Button>}
    <div className={styles.action}><Button variant="quiet" disabled={locked} onClick={cancel}>取消</Button><Button variant="primary" disabled={locked||blocked||completing&&shortfall&&!reason.trim()} onClick={()=>command.submit(`/api/production/orders/${order.id}/${action}`,{expected_revision:order.revision,reason})}>{completing?"确认本单生产已完成":"确认恢复生产"}</Button></div>
    <ProductionConfirmDialog open={discard} onOpenChange={setDiscard} title="放弃未保存的原因？"><Button onClick={()=>setDiscard(false)}>继续填写</Button><Button variant="danger" onClick={()=>{leave.allowLeave();close();}}>放弃修改</Button></ProductionConfirmDialog>{!onGuardChange&&<CompletionNavigationGuard dirty={!!reason} busy={command.busy} unknown={command.unknown} allow={allow}/>}
  </Dialog>;
}

function CompletionNavigationGuard({dirty,busy,unknown,allow}:{dirty:boolean;busy:boolean;unknown:boolean;allow:RefObject<(()=>void)|undefined>}){
  const leave=useProductionLeave(dirty,busy,unknown);
  useEffect(()=>{allow.current=leave.allowLeave;},[allow,leave.allowLeave]);
  return leave.prompt;
}
