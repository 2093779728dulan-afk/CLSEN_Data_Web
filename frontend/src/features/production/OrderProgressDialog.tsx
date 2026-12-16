import { Disclosure, Button, Dialog, FormField, GlideSelectField, Input, StatusMessage, Table } from "../../design-system";
import { ProductionConfirmDialog } from "./ProductionConfirmDialog";
import { useRef, useState } from "react";
import { useCommand, useLoad } from "./useProductionApi";
import { useProductionLeave } from "./useProductionLeave";
import { useBusinessToday } from "./workbenchDate";
import { knownOrderSum, orderProductName, progressNumber } from "./orderProgress";
import type { Document, Sku } from "./types";
import styles from "./OrderProgressDialog.module.css";
type Preset = {id:string;label:string;active:boolean};
type Presets = {revision:string;items:Preset[]};
export function OrderProgressDialog({ order, catalog, focusLine, returnFocus, close, saved, readBlocked = false }: {
  readBlocked?: boolean; order: Document; catalog: Sku[]; focusLine?: string; returnFocus: HTMLElement | null; close: () => void; saved: (result: Document) => void;
}) {
  const lines = order.lines || [];
  const [mode,setMode]=useState<"increment"|"cumulative">(order.production_completion_state==="COMPLETED"?"cumulative":"increment");
  const [values,setValues]=useState<Record<string,string>>({});
  const [selected,setSelected]=useState(lines.filter(line=>line.tracking_state!=="CLOSED").map(line=>line.id));
  const [statuses,setStatuses]=useState<Record<string,string>>(Object.fromEntries(lines.map(line=>[line.id,line.production_status||""])));
  const [bulk,setBulk]=useState(""); const [bulkStatus,setBulkStatus]=useState("");
  const today=useBusinessToday(); const [date,setDate]=useState(today); const initialDate=useRef(date);
  const [reason,setReason]=useState(""); const [closing,setClosing]=useState(false); const [error,setError]=useState("");
  const [presetRefresh,setPresetRefresh]=useState(0); const presets=useLoad<Presets>("/api/production/production-status-presets",presetRefresh);
  const [editingPresets,setEditingPresets]=useState<Preset[]|null>(null);
  const presetCommand=useCommand<Presets>(()=>{setEditingPresets(null);setPresetRefresh(v=>v+1);});
  const changes=lines.filter(line=>line.tracking_state!=="CLOSED").flatMap(line=>{
    const change:{order_line_id:string;produced_delta?:string;produced_units?:string;production_status?:string}={order_line_id:line.id};
    const value=values[line.id];
    if(value!==undefined&&value!==""&&(mode==="increment"?value!=="0":value!==line.produced_units)) {
      if(mode==="increment"&&line.produced_units!=null)change.produced_delta=value;else change.produced_units=value;
    }
    if(statuses[line.id]!.trim()!==(line.production_status||""))change.production_status=statuses[line.id]!.trim();
    return Object.keys(change).length>1?[change]:[];
  });
  const invalid=lines.some(line=>values[line.id]!==undefined&&values[line.id]!==""&&(!progressNumber(values[line.id]!)||mode==="increment"&&line.produced_units!=null&&progressNumber(values[line.id]!)&&BigInt(values[line.id]!)+BigInt(line.produced_units)>9223372036854775807n));
  const reasonRequired=mode==="cumulative"&&(order.production_completion_state==="COMPLETED"||!invalid&&lines.some(line=>line.produced_units!=null&&values[line.id]!==undefined&&values[line.id]!==""&&BigInt(values[line.id]!)<BigInt(line.produced_units)));
  const dirty=changes.length>0||!!bulk||!!bulkStatus||!!reason||date!==initialDate.current||editingPresets!==null;
  const command=useCommand<Document>(result=>{leave.allowLeave();saved(result);});
  const locked=command.busy||command.unknown||presetCommand.busy||presetCommand.unknown;
  const leave=useProductionLeave(dirty,command.busy||presetCommand.busy,command.unknown||presetCommand.unknown);
  function requestClose(){if(locked)return;if(dirty)setClosing(true);else{leave.allowLeave();close();}}
  function nextValue(line:typeof lines[number]){const value=values[line.id];if(!value||!progressNumber(value))return line.produced_units;return mode==="increment"&&line.produced_units!=null?(BigInt(line.produced_units)+BigInt(value)).toString():value;}
  function changeMode(next:typeof mode){
    if(next===mode)return;
    if(next==="increment"&&order.production_completion_state==="COMPLETED"){setError("本单生产已完成；新增生产请先恢复，更正历史可使用更正累计。");return;}
    if(next==="increment"&&lines.some(line=>line.produced_units!=null&&values[line.id]&&progressNumber(values[line.id]!)&&BigInt(values[line.id]!)<BigInt(line.produced_units))){setError("减少数量请使用更正累计。");return;}
    setValues(previous=>Object.fromEntries(lines.flatMap(line=>{const value=previous[line.id];if(!value)return next==="cumulative"&&line.produced_units!=null?[[line.id,line.produced_units]]:[];if(!progressNumber(value)||line.produced_units==null)return [[line.id,value]];return [[line.id,(next==="cumulative"?BigInt(line.produced_units)+BigInt(value):BigInt(value)-BigInt(line.produced_units)).toString()]];})));
    setMode(next);setError("");
  }
  function submit(){if(locked||readBlocked)return;if(invalid||!changes.length||!date||reasonRequired&&!reason.trim()){setError(invalid?"请检查数量。":reasonRequired?"减少累计数请填写原因。":"请填写本次更新。");return;}command.submit(`/api/production/orders/${order.id}/production-progress`,{expected_revision:order.revision,effective_date:date,reason,progress_intent:mode==="cumulative"&&reasonRequired?"CORRECTION":"REPORT",lines:changes});}
  const editableLines=lines.filter(line=>line.tracking_state!=="CLOSED");
  const allSelected=editableLines.length>0&&editableLines.every(line=>selected.includes(line.id));
  const before=knownOrderSum(lines.map(line=>line.produced_units));const after=knownOrderSum(lines.map(nextValue));
  const statusOptions=[...new Set([...(presets.value?.items?.filter(item=>item.active).map(item=>item.label)||[]),...lines.map(line=>line.production_status||"")])].filter(Boolean).map(label=>({value:label,label}));
  return <Dialog open title="批量更新生产进度" description={`${order.business_number||order.system_number} · ${order.factory_name||"工厂未登记"}`} size="large" contentClassName={styles.progressDialog} closeLabel="关闭生产进度编辑" dismissDisabled={locked} closeOnOutsideClick={false} returnFocusTarget={useRef(returnFocus)} onOpenChange={open=>{if(!open)requestClose();}}>
    <ProductionConfirmDialog open={closing} onOpenChange={setClosing} title="放弃未保存的修改？"><Button onClick={()=>setClosing(false)}>继续填写</Button><Button variant="danger" onClick={()=>{leave.allowLeave();close();}}>放弃修改</Button></ProductionConfirmDialog>
    {command.feedback}{presetCommand.feedback}{error&&<StatusMessage kind="danger" title={error}/>}
    <form onSubmit={event=>{event.preventDefault();submit();}} onKeyDown={event=>{
      if(event.key!=="Enter"||event.nativeEvent.isComposing||!(event.target instanceof HTMLInputElement)||!event.target.matches("[data-progress-quantity]"))return;
      event.preventDefault();const inputs=Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>("[data-progress-quantity]:not(:disabled)"));const next=inputs[inputs.indexOf(event.target)+1];next?.focus();next?.select();
    }}><fieldset disabled={locked} className={styles.editorFields}>
      <div className={styles.toolbar}>
        <div className={styles.modeSwitch} role="group" aria-label="数量填写方式">
          <Button variant="quiet" aria-pressed={mode==="increment"} onClick={()=>changeMode("increment")}>本次新增</Button>
          <Button variant="quiet" aria-pressed={mode==="cumulative"} onClick={()=>changeMode("cumulative")}>更正累计</Button>
        </div>
        <FormField label="更新日期" required><Input required type="date" value={date} onChange={event=>setDate(event.target.value)}/></FormField>
      </div>
      <Disclosure className={`${styles.disclosure} ${styles.bulkTools}`}>
        <summary>批量填写<span className={styles.selectionCount}>已选 {selected.length} 项</span></summary>
        <div className={styles.bulkGrid}>
          <div className={styles.bulkGroup}>
            <FormField label={mode==="increment"?"本次新增":"累计生产"}><Input aria-label="给已选规格填写同一数量" inputMode="numeric" value={bulk} onChange={event=>setBulk(event.target.value)}/></FormField>
            <Button variant="secondary" disabled={!selected.length||!progressNumber(bulk)} onClick={()=>setValues(previous=>({...previous,...Object.fromEntries(selected.map(id=>[id,bulk]))}))}>填入已选</Button>
          </div>
          <div className={styles.bulkGroup}>
            <FormField label="生产状态"><GlideSelectField ariaLabel="批量生产状态" placeholder="选择或填写状态" searchable allowCustomValue maxLength={64} menuWidth={280} value={bulkStatus} options={[...(bulkStatus?[{value:"",label:"清空状态"}]:[]),...statusOptions]} onChange={setBulkStatus}/></FormField>
            <Button aria-label="状态应用到已选" variant="secondary" disabled={!selected.length} onClick={()=>setStatuses(previous=>({...previous,...Object.fromEntries(selected.map(id=>[id,bulkStatus]))}))}>填入已选</Button>
          </div>
        </div>
      </Disclosure>
      <Table aria-label="批量生产进度" className={styles.editorTable}>
        <colgroup><col className={styles.productColumn}/><col/><col/><col className={styles.quantityColumn}/><col/><col className={styles.statusColumn}/></colgroup>
        <thead><tr>
          <th><label className={styles.productIdentity}><input type="checkbox" aria-label="选择全部可更新规格" checked={allSelected} disabled={!editableLines.length} ref={element=>{if(element)element.indeterminate=selected.length>0&&!allSelected;}} onChange={event=>setSelected(event.target.checked?editableLines.map(line=>line.id):[])}/>商品规格</label></th>
          <th>计划生产</th><th>原累计</th><th>{mode==="increment"?"本次新增":"更正累计"}</th><th>更新后</th><th>生产状态</th>
        </tr></thead>
        <tbody>{lines.map(line=>{
          const name=orderProductName(line,catalog),sku=catalog.find(item=>item.sku_id===line.sku_id),closed=line.tracking_state==="CLOSED";
          const value=values[line.id],invalidValue=!!value&&(!progressNumber(value)||mode==="increment"&&line.produced_units!=null&&progressNumber(value)&&BigInt(value)+BigInt(line.produced_units)>9223372036854775807n);
          return <tr key={line.id} data-focused-line={focusLine===line.id||undefined} data-changed={changes.some(change=>change.order_line_id===line.id)||undefined}>
            <th scope="row"><label className={styles.productIdentity}>
              <input type="checkbox" aria-label={`批量填写 ${name}`} checked={selected.includes(line.id)} disabled={closed} onChange={event=>setSelected(previous=>event.target.checked?[...previous,line.id]:previous.filter(id=>id!==line.id))}/>
              <span><strong>{sku?.style_code||name}</strong>{sku?.style_code&&<small>{[sku.standard_color,sku.standard_size].filter(Boolean).join(" / ")||name}</small>}{closed&&<small>已关闭</small>}</span>
            </label></th>
            <td data-label="计划生产">{line.planned_production_units??line.expected_units}</td>
            <td data-label="原累计">{line.produced_units??"未登记"}</td>
            <td data-label={mode==="increment"?"本次新增":"更正累计"} className={styles.quantityCell}><Input data-progress-quantity aria-invalid={invalidValue||undefined} aria-label={`${name} ${mode==="increment"&&line.produced_units!=null?"本次新增完成数量":"累计实际生产数量"}`} disabled={closed} inputMode="numeric" placeholder={line.produced_units==null?"首次累计":""} value={value||""} onChange={event=>{setValues(previous=>({...previous,[line.id]:event.target.value}));setError("");}}/></td>
            <td data-label="更新后" className={styles.afterQuantity}>{invalidValue?"待核":nextValue(line)??"未登记"}</td>
            <td data-label="生产状态" className={styles.statusCell}><GlideSelectField ariaLabel={`${name} 生产状态`} placeholder="选择或填写状态" searchable allowCustomValue maxLength={64} menuWidth={280} disabled={closed} value={statuses[line.id]||""} options={[...(statuses[line.id]?[{value:"",label:"清空状态"}]:[]),...statusOptions]} onChange={value=>setStatuses(previous=>({...previous,[line.id]:value}))}/></td>
          </tr>;
        })}</tbody>
      </Table>
      <div className={styles.extraTools}>
        <Disclosure className={styles.disclosure} open={reasonRequired||undefined}>
          <summary>{reasonRequired?"更正原因（必填）":"备注"}</summary>
          <textarea aria-label="本次备注 / 更正原因" required={reasonRequired} value={reason} maxLength={2000} onChange={event=>setReason(event.target.value)}/>
        </Disclosure>
        <Disclosure className={styles.disclosure}>
          <summary>状态预设</summary>
          {presets.error&&<StatusMessage kind="danger" title="预设读取失败" action={<Button onClick={()=>setPresetRefresh(v=>v+1)}>重试</Button>}/>}
          {!editingPresets?<Button disabled={!presets.current} onClick={()=>setEditingPresets(presets.value!.items.map(item=>({...item})))}>管理预设</Button>:<div className={styles.presetEditor}>
            <Table aria-label="生产状态预设" className={styles.presetTable}><tbody>{editingPresets.map((item,index)=><tr key={item.id}>
              <td><Input aria-label={`预设名称 ${index+1}`} value={item.label} maxLength={64} onChange={event=>setEditingPresets(items=>items!.map(p=>p.id===item.id?{...p,label:event.target.value}:p))}/></td>
              <td><label><input type="checkbox" checked={item.active} onChange={event=>setEditingPresets(items=>items!.map(p=>p.id===item.id?{...p,active:event.target.checked}:p))}/>启用</label></td>
              <td><Button variant="quiet" disabled={index===0} aria-label={`上移预设 ${index+1}`} onClick={()=>setEditingPresets(items=>{const next=[...items!];[next[index-1],next[index]]=[next[index]!,next[index-1]!];return next;})}>上移</Button></td>
            </tr>)}</tbody></Table>
            <div className={styles.presetActions}>
              <Button disabled={editingPresets.length>=50} onClick={()=>setEditingPresets(items=>[...items!,{id:crypto.randomUUID(),label:bulkStatus.trim(),active:true}])}>添加预设</Button>
              <Button disabled={readBlocked||!presets.current} onClick={()=>presetCommand.submit("/api/production/production-status-presets",{expected_revision:presets.value!.revision,items:editingPresets})}>保存预设</Button>
              <Button variant="quiet" onClick={()=>setEditingPresets(null)}>取消</Button>
            </div>
          </div>}
        </Disclosure>
      </div>
      <footer className={styles.progressFooter}>
        <div className={styles.changeSummary} role="status"><strong>{changes.length?`修改 ${changes.length} 项`:"未修改"}</strong>{changes.some(change=>change.produced_units!==undefined||change.produced_delta!==undefined)&&<span>{invalid?"数量待核":before===null||after===null?"含未登记数量":`累计 ${before} → ${after} 件`}</span>}</div>
        <div className={styles.footerActions}><Button variant="quiet" onClick={requestClose}>取消</Button><Button aria-label="核对并保存进度" variant="primary" type="submit" disabled={readBlocked||!changes.length||invalid||!date||reasonRequired&&!reason.trim()||editingPresets!==null}>保存进度</Button></div>
      </footer>
    </fieldset></form>{leave.prompt}
  </Dialog>;
}
