import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Dialog, FormField, Input } from "../../design-system";
import type { FbaBatch } from "./fbaTypes";
import type { OverviewGuard } from "./stockOverview";
import { useCommand } from "./useProductionApi";
import styles from "./FbaWorkspace.module.css";
import { StockWindowContainer } from "./stockOverview";

export function FbaTaskActions({children,hidden=false,className}:{children:ReactNode;hidden?:boolean;className?:string}){
  const container=useContext(StockWindowContainer);const footer=container?.querySelector<HTMLElement>("[data-receiving-actions]");const actions=<div className={styles.actions}>{children}</div>;
  if(hidden)return null;
  return footer?createPortal(actions,footer):<div className={className||styles.actions}>{children}</div>;
}

export function FbaReviewContainer({open,onOpenChange,title,description,dismissDisabled,children,size,contentClassName}:{open:boolean;onOpenChange:(value:boolean)=>void;title:string;description:string;dismissDisabled:boolean;children:ReactNode;size?:"large";contentClassName?:string}){
  const container=useContext(StockWindowContainer);const panel=useRef<HTMLElement>(null);
  useEffect(()=>{if(container&&open){panel.current?.scrollIntoView?.({block:"start"});panel.current?.focus();}},[container,open]);
  if(!container)return <Dialog open={open} onOpenChange={onOpenChange} title={title} description={description} dismissDisabled={dismissDisabled} size={size} contentClassName={contentClassName}>{children}</Dialog>;
  return open?<section ref={panel} tabIndex={-1} aria-label={title}><h3>{title}</h3><p>{description}</p>{children}</section>:null;
}

export function FbaReportHistory({ batch, disabled, saved, onGuardChange,onTaskChange }: {
  batch: FbaBatch; disabled: boolean; saved: (batch: FbaBatch) => void;
  onGuardChange: (guard: OverviewGuard) => void;
  onTaskChange?:(open:boolean)=>void;
}) {
  const [open, setOpen] = useState(false), [cutoff, setCutoff] = useState(""), [reason, setReason] = useState("");
  const command = useCommand<FbaBatch>(value => { setOpen(false); saved(value); });
  const busy = command.busy || command.unknown;
  useEffect(()=>onTaskChange?.(open),[open,onTaskChange]);
  useEffect(() => { onGuardChange({ dirty: open && (!!cutoff || !!reason), busy: command.busy, unknown: command.unknown }); }, [open, cutoff, reason, command.busy, command.unknown, onGuardChange]);
  useEffect(() => () => onGuardChange({ dirty: false, busy: false, unknown: false }), [onGuardChange]);
  const unresolved = batch.rows.filter(row => row.posting_block !== "HISTORY" && !batch.resolved.some(r => Number(r.source_row) === row.source_row));
  if (batch.source_kind === "MANUAL" || !unresolved.length) return null;
  const selected = unresolved.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row.business_date) && row.business_date < cutoff);
  return <>
    {command.feedback}
    <Button variant="quiet" disabled={disabled || busy} onClick={() => setOpen(true)}>将旧报告归入历史</Button>
    <FbaReviewContainer open={open} onOpenChange={setOpen} dismissDisabled={busy} title="将旧报告归入历史"
      description="按已确认的库存基准结束此前未处理的报告行，不改变库存。原报告与已入库记录继续保留。">
      <div className={styles.fields}>
        <FormField label="库存基准日期" required><Input type="date" value={cutoff} disabled={busy} onChange={e => setCutoff(e.target.value)} /></FormField>
        <FormField label="历史处理依据" required><Input value={reason} disabled={busy} onChange={e => setReason(e.target.value)} placeholder="例如：以已更新的期末库存表为准，此前报告只保留历史" /></FormField>
      </div>
      <p>{cutoff ? `${cutoff}之前的未处理行：${selected.length}行；当天及之后保留待处理。` : "请选择已确认的库存基准日期。"}</p>
      <p>本次归历史 {selected.length} 行，保留 {batch.rows.length-selected.length} 行；库存增减0。已有实收与原件继续保留。</p>
      <FbaTaskActions>
        <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>取消</Button>
        <Button variant="primary" disabled={disabled || busy || !selected.length || !reason.trim()} onClick={() => command.submit("/api/production/fba/commands/batch-history", {
          batch_id: batch.id, expected_revision: batch.revision, history_before: cutoff, reason: reason.trim(),
        })}>确认归入历史 {selected.length} 行</Button>
      </FbaTaskActions>
    </FbaReviewContainer>
  </>;
}
