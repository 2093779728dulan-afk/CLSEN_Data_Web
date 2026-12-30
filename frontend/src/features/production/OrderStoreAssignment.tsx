import { useState } from "react";
import { Button, FormDialog, FormField, Input, StatusMessage } from "../../design-system";
import { useCommand, useLoad } from "./useProductionApi";
import { useProductionLeave } from "./useProductionLeave";
import type { Document } from "./types";
import { units } from "./types";
import { ProductionConfirmDialog } from "./ProductionConfirmDialog";

type AssignmentPreview = { expected_revision: string; target_store_id: string; expected_units: string; received_units: string; preview_hash: string; inventory_delta: string };

export function OrderStoreAssignment({ order, canWrite, blocked, saved }: { order: Document; canWrite: boolean; blocked: boolean; saved: (result: Document) => void }) {
  const [open,setOpen] = useState(false);
  if (order.store_attribution !== "UNASSIGNED" || order.status !== "CONFIRMED" || !canWrite) return null;
  return <><Button variant="secondary" disabled={blocked} onClick={()=>setOpen(true)}>首次归属到当前店铺</Button>{open && <AssignmentDialog order={order} saved={saved} close={()=>setOpen(false)}/>}</>;
}

function AssignmentDialog({order,saved,close}:{order:Document;saved:(result:Document)=>void;close:()=>void}) {
  const [refresh,setRefresh] = useState(0);
  const preview = useLoad<AssignmentPreview>(`/api/production/orders/${order.id}/store-assignment`,refresh);
  const [reason,setReason] = useState("");
  const [discard,setDiscard] = useState(false);
  const [invalidated,setInvalidated] = useState(false);
  const command = useCommand<Document>(result=>{leave.allowLeave();saved(result);close();},()=>setInvalidated(true));
  const leave = useProductionLeave(!!reason,command.busy,command.unknown);
  const locked = command.busy || command.unknown;
  const canSubmit = !locked && !invalidated && preview.current && !!preview.value && !!reason.trim();
  function cancel(){if(locked)return;if(reason)setDiscard(true);else{leave.allowLeave();close();}}
  return <><FormDialog open title="首次归属到当前店铺" description="保留原单、商品规格和收货历史，本次不调整库存。" onOpenChange={value=>{if(!value)cancel();}} dismissDisabled={locked} closeOnOutsideClick={false}
    onSubmit={event=>{event.preventDefault();if(canSubmit && preview.value)command.submit(`/api/production/orders/${order.id}/assign-store`,{expected_revision:preview.value.expected_revision,preview_hash:preview.value.preview_hash,reason});}}
    actions={<>
      <Button type="button" variant="quiet" disabled={locked} onClick={()=>{setInvalidated(false);setRefresh(value=>value+1);}}>重新读取预览</Button>
      <Button type="button" variant="secondary" disabled={locked} onClick={cancel}>取消</Button>
      <Button type="submit" variant="primary" disabled={!canSubmit}>确认首次归店</Button>
    </>}>
    {preview.error && <StatusMessage kind="warning" title="暂不能办理归店">{preview.error}</StatusMessage>}
    {preview.value && !preview.error && <p>归属当前所选店铺 · 跟踪目标<strong>{units(preview.value.expected_units)}件</strong> · 已收货<strong>{units(preview.value.received_units)}件</strong></p>}
    <FormField label="首次归店依据" required hint="先在商品资料确认本单全部规格的店铺归属。"><Input required value={reason} maxLength={2000} disabled={locked} onChange={e=>setReason(e.target.value)}/></FormField>
    {command.feedback}
  </FormDialog>
    {leave.prompt}
    <ProductionConfirmDialog open={discard} onOpenChange={setDiscard} title="放弃未保存的归店依据？"><Button onClick={()=>setDiscard(false)}>继续填写</Button><Button variant="danger" onClick={()=>{leave.allowLeave();close();}}>放弃修改</Button></ProductionConfirmDialog>
  </>;
}
