import { businessStoreUrl } from "../../api/businessStore";
import { useEffect, useRef, useState } from "react";
import { writeApi } from "../../api/client";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { Button, Dialog, FormField, Input, LinkButton, Pagination, StatusMessage, Table } from "../../design-system";
import { useCommand } from "./useProductionApi";
import { useBusinessToday } from "./workbenchDate";
import { StockImpact } from "./StockMovementFields";
import styles from "./InventoryCountExchange.module.css";

export type CountExchangeGuard = { dirty: boolean; busy: boolean; unknown: boolean };
type CountRow = { row: number; sku_id: string; sku_label: string; quality: string; quality_label: string; units: string; before_units: string; delta_units: string; expected_balance_revision: string };
type CountPreview = { filename: string; warehouse_id: string; owner_id: string; warehouse_name: string; fba_scope_id?: string; fba_revision?: string; rows: CountRow[]; issues: { row: number; message: string }[]; unchanged_rows: number; source_digest: string; table_baseline?: {id: string} };
type Draft = { id: string; revision: string };
type ImpactPreview = { expected_revision: string; preview_hash: string; impacts?: { warehouse_id: string; sku_id: string; on_hand_before: string; on_hand_after: string; free_before: string | null; free_after: string | null }[] };

export function InventoryCountExchange({ warehouse, owner, canWrite, saved, onGuard }: {
  warehouse: string; owner: string; canWrite: boolean; saved: () => void; onGuard: (value: CountExchangeGuard) => void;
}) {
  const [open, setOpen] = useState(false), [result, setResult] = useState<CountPreview>();
  const [date, setDate] = useState(useBusinessToday()), [reason, setReason] = useState("");
  const [uploading, setUploading] = useState(false), [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft>(), [impact, setImpact] = useState<ImpactPreview>();
  const [discard, setDiscard] = useState(false), [page, setPage] = useState(1), [complete, setComplete] = useState(false);
  const { generation, registerSensitivePurge } = useAuthzGeneration();
  const active = useRef(true), current = useRef({ warehouse, owner, generation });
  current.current = { warehouse, owner, generation };
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  function reset() { setResult(undefined); setDraft(undefined); setImpact(undefined); setReason(""); setError(""); setDiscard(false); setPage(1); }
  useEffect(() => registerSensitivePurge(() => {setOpen(false);setResult(undefined);setDraft(undefined);setImpact(undefined);setReason("");setError("");setComplete(false);}), [registerSensitivePurge]);
  const posted = useCommand<unknown>(() => { setOpen(false); reset(); setComplete(true); saved(); }, () => setImpact(undefined));
  const preview = useCommand<ImpactPreview>(setImpact);
  const create = useCommand<Draft>(value => {
    setDraft(value);
    preview.submit(`/api/production/inventory/documents/${value.id}/preview`, { expected_revision: value.revision });
  });
  const busy = uploading || create.busy || preview.busy || posted.busy;
  const unknown = create.unknown || preview.unknown || posted.unknown;
  const locked = busy || unknown;
  const dirty = open && (!!result || !!reason);
  useEffect(() => { onGuard({dirty, busy, unknown}); }, [dirty, busy, unknown, onGuard]);
  useEffect(() => () => onGuard({dirty: false, busy: false, unknown: false}), [onGuard]);
  const query = new URLSearchParams({warehouse_id: warehouse, owner_id: owner});
  async function upload(file: File) {
    if (locked || draft) return;
    setResult(undefined); setError(""); setPage(1);
    if (!file.name.toLowerCase().endsWith(".xlsx") || !file.size || file.size > 2_000_000) { setError("请选择不超过2MB且非空的库存XLSX文件。"); return; }
    const start = current.current;
    setUploading(true); setError(""); setResult(undefined); setPage(1);
    try {
      const value = await writeApi<CountPreview>(`/api/production/inventory/count-exchange/preview?${query}&filename=${encodeURIComponent(file.name)}`, { rawBody: file, headers: {"Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}, idempotent: false });
      if (active.current && JSON.stringify(current.current) === JSON.stringify(start)) setResult(value);
    } catch (failure) {
      if (active.current && JSON.stringify(current.current) === JSON.stringify(start)) setError(failure instanceof Error ? failure.message : "库存表读取未完成，请保留原文件重试。");
    } finally { if (active.current) setUploading(false); }
  }
  function dismiss() { if (locked) return; if (dirty) setDiscard(true); else setOpen(false); }
  const valid = !!result?.rows.length && !result.issues.length && !!date && !!reason.trim();
  const evidence = `${reason.trim()}\n盘点文件：${result?.filename}\n来源摘要：${result?.source_digest}${result?.table_baseline ? `\n盘点来源：${result.table_baseline.id}` : ""}`;
  function save() {
    if (!valid || !result || locked) return;
    if (result.fba_scope_id) {
      posted.submit("/api/production/fba/commands/stocktake", {scope_id: result.fba_scope_id, expected_revision: result.fba_revision, business_date: date, reason: evidence, lines: result.rows.map(row => ({sku_id: row.sku_id, units: row.units, balance_revision: row.expected_balance_revision}))});
    } else {
      create.submit("/api/production/inventory/documents", {warehouse_id: warehouse, owner_id: owner, kind: "ADJUST", business_date: date, reason: evidence, lines: result.rows.map(row => ({sku_id: row.sku_id, quality: row.quality, units: row.units, purpose: "COUNT", counted_on: date, evidence, expected_balance_revision: row.expected_balance_revision}))});
    }
  }
  return <>
    <LinkButton className={styles.trigger} variant="secondary" reloadDocument download to={businessStoreUrl(`/api/production/inventory/count-exchange/export?${query}`)}>导出库存</LinkButton>
    {canWrite && <Button className={styles.trigger} variant="secondary" onClick={() => {setComplete(false);setOpen(true);}}>导入盘点</Button>}
    {complete && <StatusMessage kind="success" title="库存盘点已确认" />}
    <Dialog open={open} onOpenChange={value => {if (!value) dismiss();}} title="导入库存盘点" description="导入只核对差异，确认后才调整库存。实盘总数不是新增入库数量。" contentClassName={styles.dialog} size="large" dismissDisabled={locked} closeOnOutsideClick={false}>
      <div className={styles.body}>
        <div className={styles.upload}><FormField label="选择导出的库存表"><Input type="file" accept=".xlsx" disabled={locked || !!draft} onChange={event => {const file = event.target.files?.[0];event.target.value = "";if (file) void upload(file);}} /></FormField><LinkButton variant="quiet" reloadDocument download to={businessStoreUrl(`/api/production/inventory/count-exchange/export?${query}`)}>重新导出当前库存</LinkButton></div>
        {uploading && <p role="status">正在核对仓库、商品、库存版本和盘点数量…</p>}
        {error && <StatusMessage kind="danger" title="导入未完成">{error}</StatusMessage>}
        {result && <>
          <p className={styles.summary}>{result.warehouse_name} · {result.rows.length}项数量变化 · {result.unchanged_rows}项未填写或未改动</p>
          {result.table_baseline && <div><LinkButton variant="quiet" reloadDocument download to={businessStoreUrl(`/api/production/table-baselines/${result.table_baseline.id}/original`)}>下载本次盘点原件</LinkButton></div>}
          {!!result.issues.length && <StatusMessage kind="danger" title="请修正以下问题后重新导入">{result.issues.map((issue, i) => <p key={i}>库存盘点 · {issue.row ? `第${issue.row}行：` : ""}{issue.message}</p>)}</StatusMessage>}
          {!result.issues.length && !result.rows.length && <StatusMessage kind="info" title="没有需要调整的数量">未修改的表格不会重复入库；可关闭或修改实盘总数后重新导入。</StatusMessage>}
          {!!result.rows.length && <><Table aria-label="库存盘点差异"><thead><tr><th>商品规格</th><th>状态</th><th>当前数量</th><th>实盘总数</th><th>差额</th></tr></thead><tbody>{result.rows.slice((page - 1) * 20, page * 20).map(row => <tr key={`${row.sku_id}:${row.quality}`}><th scope="row">{row.sku_label}</th><td>{row.quality_label}</td><td>{row.before_units}</td><td>{row.units}</td><td>{BigInt(row.delta_units) > 0n ? "+" : ""}{row.delta_units}</td></tr>)}</tbody></Table>{result.rows.length > 20 && <Pagination page={page} totalItems={result.rows.length} totalPages={Math.ceil(result.rows.length / 20)} onPageChange={setPage} />}</>}
          {result.fba_scope_id && <p>FBA待检和不可售数量保留原分类；如需变更，请使用“调整可售状态”。</p>}
        </>}
        <div className={styles.fields}><FormField label="实际盘点日期"><Input type="date" disabled={locked || !!draft} value={date} onChange={e => setDate(e.target.value)} /></FormField><FormField label="盘点依据"><Input maxLength={1400} disabled={locked || !!draft} value={reason} onChange={e => setReason(e.target.value)} placeholder="填写实际清点依据" /></FormField></div>
        {create.feedback}{preview.feedback}{posted.feedback}
        {draft && <StatusMessage kind="info" title="盘点草稿已保存，尚未改变库存"><LinkButton variant="quiet" to={`/production/warehouses/${warehouse}?owner=${owner}&tab=adjust&adjust_view=count&document=${draft.id}`}>查看盘点草稿</LinkButton>{!impact && <Button variant="secondary" disabled={locked} onClick={() => preview.submit(`/api/production/inventory/documents/${draft.id}/preview`, {expected_revision: draft.revision})}>重新核对库存影响</Button>}</StatusMessage>}
        {impact && <><p>服务端已重新核对库存影响。请核对上表数量，确认后才生效。</p><StockImpact impacts={impact.impacts} skuName={id => result?.rows.find(row => row.sku_id === id)?.sku_label || `SKU ${id}`} warehouseName={() => result?.warehouse_name || "当前仓库"} /></>}
        <div className={styles.actions}><Button variant="secondary" disabled={locked} onClick={dismiss}>取消</Button>{draft ? <Button variant="primary" disabled={locked || !impact} onClick={() => {if (impact) posted.submit(`/api/production/inventory/documents/${draft.id}/confirm`, {expected_revision: impact.expected_revision, preview_hash: impact.preview_hash, reason: evidence});}}>确认调整库存</Button> : <Button variant="primary" disabled={locked || !valid} onClick={save}>{result?.fba_scope_id ? "确认调整库存" : "保存草稿并核对"}</Button>}</div>
        {discard && <section className={styles.discard} role="alert"><strong>关闭当前盘点？</strong><p>{draft ? "已保存的草稿保留在盘点记录中，当前尚未过账。" : "本次尚未确认，关闭后需重新导入表格。"}</p><div className={styles.actions}><Button onClick={() => setDiscard(false)}>继续核对</Button><Button variant="secondary" onClick={() => {reset();setOpen(false);}}>关闭盘点</Button></div></section>}
      </div>
    </Dialog>
  </>;
}
