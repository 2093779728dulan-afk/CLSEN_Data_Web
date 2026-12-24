import { businessStoreUrl } from "../../api/businessStore";
import { useEffect, useState } from "react";
import { Button, Disclosure, FormField, Input, LinkButton, Pagination, StatusMessage, Table } from "../../design-system";
import { FbaFileUpload } from "./FbaFileUpload";
import type { OverviewGuard } from "./stockOverview";
import { useCommand, useLoad } from "./useProductionApi";
import styles from "./FbaWorkspace.module.css";

type ReportRow = {sku_id: string; seller_sku: string; source_row: string; available: string; on_hand: string | null; reserved: string | null; unsellable: string | null};
type Preview = {source_id: string; snapshot_on: string; rows: ReportRow[]; excluded_rows: {source_row: string; seller_sku: string; reason: string}[]; missing_skus: number};
type Report = {id: string; source_id: string; report_on: string; rows: ReportRow[]; reason: string};
type Reports = {latest: Report | null; history: Omit<Report, "rows">[]};
const number = (value: string | null) => value === null ? "未提供" : BigInt(value).toLocaleString("zh-CN");

export function FbaCurrentInventory({scopeId, canWrite, saved, onGuard}: {scopeId: string; canWrite: boolean; saved: () => void; onGuard: (value: OverviewGuard) => void}) {
  const [revision, setRevision] = useState(0);
  const data = useLoad<Reports>(`/api/production/fba/inventory-reports?scope_id=${scopeId}`, revision);
  const [expectedLatest, setExpectedLatest] = useState("0");
  const [preview, setPreview] = useState<Preview>();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [uploadGuard, setUploadGuard] = useState<OverviewGuard>({dirty: false, busy: false, unknown: false});
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const command = useCommand(() => {setPreview(undefined); setReason(""); setConfirmed(false); setRevision(value => value + 1); saved();});
  const locked = command.busy || command.unknown;
  useEffect(() => {onGuard({dirty: !!preview || uploadGuard.dirty, busy: command.busy || uploadGuard.busy, unknown: command.unknown || uploadGuard.unknown});}, [preview, uploadGuard, command.busy, command.unknown, onGuard]);
  useEffect(() => () => onGuard({dirty: false, busy: false, unknown: false}), [onGuard]);
  const latest = data.value?.latest;
  const rows = preview?.rows || latest?.rows || [];
  const matching = rows.filter(row => row.seller_sku.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className={styles.panel} aria-label="当前亚马逊库存报告">
    <h2>亚马逊库存报告</h2>
    <p>以最新已保存报告为准，非实时接口。报告只保存一次库存快照，不增加或覆盖系统账面库存。</p>
    {data.error && <StatusMessage kind="danger" title="库存报告读取失败">{data.error}<Button variant="secondary" disabled={locked} onClick={() => setRevision(value => value + 1)}>重试读取报告</Button></StatusMessage>}
    {command.feedback}
    {!latest && data.value && <StatusMessage kind="info" title="尚未提供当前库存报告">请读取亚马逊物流库存CSV；系统账面库存可在本仓“库存”页查看。</StatusMessage>}
    {latest && <p>最新报告截至 {latest.report_on} · {latest.rows.length} 个规格 · 可售 {number(latest.rows.reduce((sum, row) => sum + BigInt(row.available), 0n).toString())} 件 <LinkButton variant="quiet" reloadDocument to={businessStoreUrl(`/api/production/fba/inventory-reports/${scopeId}/${latest.id}/original`)}>下载原报告</LinkButton></p>}
    {canWrite && <FbaFileUpload key={revision} identity compact disabled={locked || !!preview} path={`/api/production/fba/inventory-report-preview?scope_id=${scopeId}`} label="亚马逊物流库存CSV" onGuardChange={setUploadGuard} saved={value => {setPreview(value as unknown as Preview); setExpectedLatest(latest?.id || "0"); setConfirmed(false);}} />}
    {preview && <>
      <h3>报告预览 · {preview.snapshot_on}</h3>
      <p>{preview.rows.length} 个规格；{preview.excluded_rows.length} 行零库存资料隔离；{preview.missing_skus} 个目录规格未出现在报告，继续保留未知。</p>
      {latest && preview.snapshot_on < latest.report_on && <p>此报告早于当前报告，保存后仅保留历史，不替换最新报告。</p>}
      <FormField label="报告核对说明" required><Input disabled={locked} value={reason} maxLength={2000} onChange={event => setReason(event.target.value)} /></FormField>
      <label><input type="checkbox" disabled={locked} checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />已核对店铺、报告日期和数量；保存报告不会产生库存增减。</label>
      <div className={styles.actions}><Button disabled={locked || !data.current || !confirmed || !reason.trim()} onClick={() => command.submit("/api/production/fba/commands/inventory-report", {scope_id: scopeId, source_id: preview.source_id, expected_latest_id: expectedLatest, report_confirmed: confirmed, reason})}>保存库存报告</Button><Button variant="secondary" disabled={locked} onClick={() => {setPreview(undefined); setReason(""); setConfirmed(false); setRevision(value => value + 1);}}>取消预览</Button></div>
    </>}
    {!!rows.length && <><Input type="search" aria-label="搜索报告SKU" value={query} onChange={event => {setQuery(event.target.value);setPage(1);}} />
      <div className={styles.scroll}><Table aria-label={preview ? "库存报告预览" : "最新库存报告明细"}><thead><tr><th>SKU</th><th>可售</th><th>实际在库</th><th>预留</th><th>不可售</th></tr></thead><tbody>{matching.slice((Math.min(page,Math.max(1,Math.ceil(matching.length/20)))-1)*20,Math.min(page,Math.max(1,Math.ceil(matching.length/20)))*20).map(row => <tr key={row.sku_id}><th scope="row">{row.seller_sku}</th><td>{number(row.available)}</td><td>{number(row.on_hand)}</td><td>{number(row.reserved)}</td><td>{number(row.unsellable)}</td></tr>)}</tbody></Table></div>
      <Pagination page={Math.min(page,Math.max(1,Math.ceil(matching.length/20)))} totalItems={matching.length} totalPages={Math.max(1,Math.ceil(matching.length/20))} onPageChange={setPage} itemLabel="规格"/>
    </>}
    {!!data.value?.history.length && <Disclosure><summary>历史库存报告</summary>{data.value.history.map(report => <p key={report.id}>{report.report_on} · {report.reason} <LinkButton variant="quiet" reloadDocument to={businessStoreUrl(`/api/production/fba/inventory-reports/${scopeId}/${report.id}/original`)}>下载原报告 #{report.id}</LinkButton></p>)}</Disclosure>}
  </section>;
}
