import { useEffect, useState } from "react";
import { Button, FormField, Input } from "../../design-system";
import { FbaReviewContainer,FbaTaskActions } from "./FbaReportHistory";
import type { FbaBatch, FbaDecision } from "./fbaTypes";
import type { OverviewGuard } from "./stockOverview";
import { useCommand } from "./useProductionApi";
import styles from "./FbaWorkspace.module.css";

export function FbaHistoricalReview({ batch, disabled, saved, onGuardChange,onTaskChange }: {
  batch: FbaBatch; disabled: boolean; saved: (batch: FbaBatch) => void;
  onGuardChange: (guard: OverviewGuard) => void;
  onTaskChange?:(open:boolean)=>void;
}) {
  const unresolved = batch.rows.filter(row => row.historical_source_candidate && !batch.resolved.some(r => Number(r.source_row) === row.source_row));
  const eligible = unresolved.filter(row => row.historical_source_candidate?.review_available && /^-?[1-9][0-9]*$/.test(row.quantity) && !row.existing_candidates.length && !row.same_file_candidates.length && !batch.issues.some(issue => issue.row === row.source_row) && (BigInt(row.quantity) > 0n || row.historical_source_candidate.correction_candidates.length === 1));
  const [open, setOpen] = useState(false);
  useEffect(()=>onTaskChange?.(open),[open,onTaskChange]);
  const [selected, setSelected] = useState(() => eligible.map(row => row.source_row));
  const [evidence, setEvidence] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const selectionChanged = selected.join(",") !== eligible.map(row => row.source_row).join(",");
  const command = useCommand<FbaBatch>(result => { setOpen(false); saved(result); });
  const busy = command.busy || command.unknown;
  useEffect(() => {
    onGuardChange({dirty: open && (confirmed || !!evidence || selectionChanged), busy: command.busy, unknown: command.unknown});
  }, [open, confirmed, evidence, selectionChanged, command.busy, command.unknown, onGuardChange]);
  useEffect(() => () => onGuardChange({dirty: false, busy: false, unknown: false}), [onGuardChange]);
  if (!unresolved.length) return null;
  const chosen = eligible.filter(row => selected.includes(row.source_row));
  const quantity = chosen.reduce((sum, row) => sum + BigInt(row.quantity), 0n);
  function save() {
    const decisions: FbaDecision[] = batch.rows.map(row => {
      const previous = batch.decisions.find(d => String(d.source_row) === String(row.source_row)) || {source_row: String(row.source_row), decision: "PENDING" as const};
      if (!chosen.includes(row)) return previous;
      const source = row.historical_source_candidate!;
      return {...previous, decision: "NEW", historical_receipt: true,
        historical_source: {source_id: source.source_id, source_row: source.source_row, snapshot_on: source.snapshot_on,
          excluded_snapshots: source.excluded_snapshots, not_included_confirmed: confirmed, evidence},
        event_key: `historical-receipt:${source.source_id.slice(0,16)}:${row.fingerprint}`,
        reason: `历史在途接收核对：${evidence}`, allocations: [], receipt_links: [],
        ...(BigInt(row.quantity) < 0n ? {correction_of: source.correction_candidates[0]!.event_key} : {}),
      };
    });
    void command.submit("/api/production/fba/commands/batch-save", {
      batch_id: batch.id, expected_revision: batch.revision, decisions,
      reason: `历史在途接收核对：${evidence}`,
    });
  }
  return <>
    <Button variant="secondary" disabled={disabled} onClick={() => setOpen(true)}>核对历史在途接收</Button>
    <FbaReviewContainer open={open} onOpenChange={setOpen} dismissDisabled={busy} size="large" title="核对历史在途接收" contentClassName={styles.historicalDialog}
      description="保留原始日期和来源。保存草稿不改库存，确认后才入账。">
      <div className={styles.historicalReview}>
        {command.feedback}
        <p>{[...new Set(unresolved.map(row=>row.raw["Reference ID"]))].join("、")} · {chosen.length}行 / {quantity.toString()}件，{batch.rows.length-batch.resolved.length-chosen.length}行待核</p>
        <div className={styles.scroll}><table className={styles.table} aria-label="历史在途接收核对">
          <thead><tr><th>选择</th><th>商品规格</th><th>期初在途</th><th>本次接收</th><th>库存依据</th></tr></thead>
          <tbody>{[...eligible,...unresolved.filter(row=>!eligible.includes(row))].map(row => <tr key={row.source_row}>
            <td><input type="checkbox" aria-label={`历史接收 ${row.raw.MSKU}`} checked={selected.includes(row.source_row) && eligible.includes(row)} disabled={busy || !eligible.includes(row)} onChange={e => setSelected(value => e.target.checked ? [...value, row.source_row] : value.filter(id => id !== row.source_row))}/></td>
            <th scope="row">{row.raw.MSKU}</th><td>{row.historical_source_candidate!.opening_units}</td><td>{row.quantity}</td>
            <td>{row.historical_source_candidate!.basis_label}{/^-[1-9][0-9]*$/.test(row.quantity) && row.historical_source_candidate!.correction_candidates.length === 1 && <p>更正原接收 #{row.historical_source_candidate!.correction_candidates[0]!.event_id}</p>}</td>
          </tr>)}</tbody>
        </table></div>
        <FormField label="核对依据" required><Input disabled={busy} value={evidence} onChange={e => setEvidence(e.target.value)} placeholder="填写货件、装箱或原接收记录的核对依据"/></FormField>
        <label className={styles.historicalConfirm}><input type="checkbox" disabled={busy} checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>已核实所选接收未计入现有账面推算；缺少依据的明细继续待核。</label>
        <FbaTaskActions><Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>取消</Button><Button disabled={busy || !chosen.length || !confirmed || !evidence.trim()} onClick={save}>保存 {chosen.length} 行 · {quantity.toString()} 件核对草稿</Button></FbaTaskActions>
      </div>
    </FbaReviewContainer>
  </>;
}
