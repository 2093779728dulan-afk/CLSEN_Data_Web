import * as Popover from "@radix-ui/react-popover";
import { cloneElement, useId, useRef, type ReactElement } from "react";
import { Button, type ButtonProps } from "./Button";
import styles from "./Popconfirm.module.css";

export type PopconfirmProps = {
  trigger: ReactElement<ButtonProps>; title: string; description: string;
  open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void;
  confirmLabel: string; busy?: boolean; disabled?: boolean;
};

/** Low-risk, reversible choices only. Inventory posting keeps its full impact review. */
export function Popconfirm({ trigger, title, description, open, onOpenChange, onConfirm, confirmLabel, busy=false, disabled=false }: PopconfirmProps) {
  const titleId=useId(), descriptionId=useId();const cancel=useRef<HTMLButtonElement>(null);
  return <Popover.Root open={open} onOpenChange={value=>{if(!busy&&(!value||!disabled))onOpenChange(value);}}>
    <Popover.Trigger asChild>{cloneElement(trigger,{disabled:disabled||busy||trigger.props.disabled})}</Popover.Trigger>
    <Popover.Portal><Popover.Content role="dialog" aria-labelledby={titleId} aria-describedby={descriptionId} className={styles.content} align="end" sideOffset={8} collisionPadding={12}
      onOpenAutoFocus={event=>{event.preventDefault();cancel.current?.focus();}}
      onEscapeKeyDown={event=>{if(busy)event.preventDefault();}}
      onInteractOutside={event=>{if(busy)event.preventDefault();}}>
      <h3 id={titleId}>{title}</h3><p id={descriptionId}>{description}</p>
      <div className={styles.actions}><Button ref={cancel} variant="quiet" disabled={busy} onClick={()=>onOpenChange(false)}>取消</Button><Button variant="primary" disabled={disabled} loading={busy} loadingLabel="正在处理" onClick={()=>{if(!busy&&!disabled)onConfirm();}}>{confirmLabel}</Button></div>
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
