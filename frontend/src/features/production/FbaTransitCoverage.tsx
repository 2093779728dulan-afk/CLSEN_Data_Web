import { useEffect, useState } from "react";
import { Button, Disclosure, FormField, Input, StatusMessage, Table } from "../../design-system";
import type { OverviewGuard } from "./stockOverview";
import type { TransitOpeningRow } from "./TransitOpening";
import { useCommand, useLoad } from "./useProductionApi";
import styles from "./FbaWorkspace.module.css";

type Coverage = { id: string; sku_id: string; units: string; business_date: string; evidence: string; actor_name: string; reversal_of: string | null; reversed_by: string | null };
type Opening = { scope_id: string; source_id: string; business_today: string; rows: (TransitOpeningRow & {source_row: string})[]; history: Coverage[] };

export function FbaTransitCoverage({ scopeId, canWrite, refresh, saved, onGuardChange }: {
  scopeId: string; canWrite: boolean; refresh: number; saved: () => void; onGuardChange: (guard: OverviewGuard) => void;
}) {
  const [revision, setRevision] = useState(0);
  const data = useLoad<Opening>(`/api/production/fba/transit-opening?scope_id=${scopeId}`, `${refresh}:${revision}`);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [dateInput, setDate] = useState("");
  const date = dateInput || data.value?.business_today || "";
  const today = data.value?.business_today || "";
  const [confirmed, setConfirmed] = useState(false);
  const [preview, setPreview] = useState(false);
  const [reversal, setReversal] = useState<Coverage>();
  const command = useCommand(() => {
    setAmounts({}); setReason(""); setConfirmed(false); setPreview(false); setReversal(undefined);
    setRevision(value => value + 1); saved();
  });
  const locked = command.busy || command.unknown;
  const dirty = !!reason || Object.values(amounts).some(Boolean) || !!reversal;
  useEffect(() => { onGuardChange({ dirty, busy: command.busy, unknown: command.unknown }); }, [dirty, command.busy, command.unknown, onGuardChange]);
  useEffect(() => () => onGuardChange({dirty: false, busy: false, unknown: false}), [onGuardChange]);
  const rows = data.value?.rows || [];
  const chosen = rows.filter(row => reversal ? row.sku_id === reversal.sku_id : !!amounts[row.sku_id]);
  const amount = (sku: string) => reversal?.units || amounts[sku] || "";
  const valid = chosen.length > 0 && chosen.every(row => /^[1-9][0-9]{0,17}$/.test(amount(row.sku_id)) && BigInt(amount(row.sku_id)) <= BigInt(reversal ? row.received_units || "0" : row.remaining_units ?? row.units));
  const quantity = valid ? chosen.reduce((sum, row) => sum + BigInt(amount(row.sku_id)), 0n) : 0n;
  function resetPreview() { setPreview(false); setConfirmed(false); }
  function submit() {
    if (!data.value || !valid || !preview || !confirmed) return;
    command.submit(`/api/production/fba/commands/transit-${reversal ? "reverse" : "settle"}`, {
      scope_id: scopeId, source_id: data.value.source_id, business_date: date, reason, included_confirmed: !reversal && confirmed, reversal_confirmed: !!reversal && confirmed,
      lines: chosen.map(row => ({sku_id: row.sku_id, source_row: row.source_row, units: amount(row.sku_id), expected_settled: row.received_units || "0", ...(reversal ? {coverage_id: reversal.id} : {})})),
    });
  }
  return <section className={styles.panel} aria-label="已入库存的历史在途核销">
    <h3>已计入库存，仅核销在途</h3>
    <p>核销已包含在现有库存中的历史数量，库存增减为0；未入账接收仍使用下方收货表。</p>
    {command.feedback}
    {data.error && <StatusMessage kind="warning" title="期初在途尚未就绪">{data.error}</StatusMessage>}
    {!data.value && !data.error && <p>正在读取期初在途…</p>}
    {data.value && <>
      <fieldset disabled={!canWrite || locked || preview} style={{border: 0, padding: 0, minWidth: 0}}>
        {reversal && <p>撤销核销 #{reversal.id}，恢复历史待核销数量，库存仍不变。</p>}
        <div className={styles.scroll}><Table aria-label="已计入库存核销明细"><thead><tr><th>SKU</th><th>原期初</th><th>已核销</th><th>待核销</th>{canWrite && <th>本次{reversal ? "撤销" : "核销"}</th>}</tr></thead>
          <tbody>{rows.filter(row => !reversal || row.sku_id === reversal.sku_id).map(row => <tr key={row.sku_id}><th scope="row">{row.sku_label}</th><td>{row.units}</td><td>{row.received_units ?? "待核"}</td><td>{row.remaining_units ?? row.units}</td>{canWrite && <td><Input aria-label={`${row.sku_label}本次核销`} inputMode="numeric" value={amount(row.sku_id)} disabled={!!reversal || (row.remaining_units ?? row.units) === "0"} onChange={event => {setAmounts(value => ({...value, [row.sku_id]: event.target.value})); resetPreview();}} /></td>}</tr>)}</tbody>
        </Table></div>
        {canWrite && <>
          {!reversal && <Button variant="secondary" onClick={() => {setAmounts(Object.fromEntries(rows.filter(row => BigInt(row.remaining_units ?? row.units) > 0n).map(row => [row.sku_id, row.remaining_units ?? row.units]))); resetPreview();}}>填写全部剩余核销量</Button>}
          <FormField label="核销日期" hint="按店铺报告时区记录核对日期，不代替实际接收日期。" required><Input type="date" value={date} min={rows[0]?.snapshot_on} max={today} onChange={event => {setDate(event.target.value); resetPreview();}} /></FormField>
          <FormField label={reversal ? "撤销依据" : "已计入库存的依据"} required><Input value={reason} maxLength={2000} placeholder="填写已覆盖的库存记录或核对说明" onChange={event => {setReason(event.target.value); resetPreview();}} /></FormField>
          {!!chosen.length && !valid && <p role="alert">数量须为正整数，不能超过当前可核销数量。</p>}
        </>}
      </fieldset>
      {canWrite && <div className={styles.actions}>
        {preview ? <><p>本次{reversal ? "撤销" : "核销"} {chosen.length} 个规格，共 {quantity.toString()} 件；库存变化：0 件。</p>
          <label><input type="checkbox" disabled={locked} checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>{reversal ? "已核实本次只撤销所选历史核销，库存数量保持不变。" : "已核实这些数量已计入现有库存，本次只调整历史在途核销记录。"}</label>
          <Button variant="secondary" disabled={locked} onClick={resetPreview}>返回修改</Button>
          <Button disabled={locked || !confirmed || !valid} onClick={submit}>确认{reversal ? "撤销核销" : "仅核销在途"}</Button>
        </> : <Button disabled={locked || !valid || !reason.trim() || !date || date > today || date < (rows[0]?.snapshot_on || "")} onClick={() => setPreview(true)}>预览核销</Button>}
        <Button variant="quiet" disabled={locked} onClick={() => {resetPreview(); setRevision(value => value + 1);}}>刷新核销状态</Button>
        {dirty && <Button variant="quiet" disabled={locked} onClick={() => {setAmounts({}); setReason(""); setReversal(undefined); resetPreview();}}>取消本次填写</Button>}
      </div>}
      <Disclosure><summary>历史核销记录（{data.value.history.length}）</summary>{data.value.history.map(item => <div key={item.id}>
        <p>#{item.id} · {rows.find(row => row.sku_id === item.sku_id)?.sku_label || item.sku_id} · {item.units}件 · {item.business_date} · {item.actor_name} · {item.reversal_of ? `撤销 #${item.reversal_of}` : item.reversed_by ? "已撤销" : "已核销"}</p><p>{item.evidence}</p>
        {canWrite && !item.reversal_of && !item.reversed_by && <Button variant="secondary" disabled={locked || dirty || preview} onClick={() => {setReversal(item); setDate(today); resetPreview();}}>撤销核销 #{item.id}</Button>}
      </div>)}</Disclosure>
    </>}
  </section>;
}
