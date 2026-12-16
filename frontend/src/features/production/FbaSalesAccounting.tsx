import { useEffect, useState } from "react";
import { Button, Dialog, LinkButton, StatusMessage, Table } from "../../design-system";
import { useCommand, useLoad } from "./useProductionApi";
import type { FbaInventoryView, FbaScope, FbaState } from "./fbaTypes";
import type { Sku } from "./types";
import styles from "./FbaWorkspace.module.css";

type Preview = {
  scope_id: string; mode: string; basis: string; inventory_delta: string;
  negative_skus: string; deficit_units: string;
  lines: { sku_id: string; before: string; delta: string; after: string; report_dates: string[] }[];
};
type Guard = { dirty: boolean; busy: boolean; unknown: boolean };

export function FbaSalesAccounting({ open, close, scope, catalog, saved, onGuard }: {
  open: boolean; close: () => void; scope: FbaScope; catalog: Sku[]; saved: () => void; onGuard: (guard: Guard) => void;
}) {
  const [revision, setRevision] = useState(0);
  const [rejectedBasis, setRejectedBasis] = useState<string>();
  const [completed, setCompleted] = useState(false);
  const preview = useLoad<Preview>(`/api/production/fba/daily/sales-preview?scope_id=${scope.id}`, revision, open && !completed);
  const command = useCommand<FbaState>(() => { setCompleted(true); saved(); }, () => setRejectedBasis(preview.value?.basis));
  const locked = command.busy || command.unknown;
  const stale = command.errorCode === "fba_sales_preview_stale" || command.errorCode === "catalog_revision_conflict";
  useEffect(() => { onGuard({ dirty: false, busy: command.busy, unknown: command.unknown }); }, [command.busy, command.unknown, onGuard]);
  const value = preview.current ? preview.value : undefined;
  const delta = value ? BigInt(value.inventory_delta) : 0n;
  return <Dialog open={open} title="FBA销售账面记账" size="large" closeOnOutsideClick={false} dismissDisabled={locked} onOpenChange={value => { if (!value) close(); }}>
    <div className={`${styles.workspace} ${styles.qualityForm}`}>
      {completed ? <StatusMessage kind="success" title="销售已入账，已启用FBA账面负库存">可在库存页查看账面缺口与流水。后续已发布日报自动记账；实物退回待核记录继续保留。</StatusMessage> : <>
        <p className={styles.qualityHelp}>本次仅按已发布日报补齐销售扣账，负数表示账面缺口。实际发货仍受可发量限制，后续真实收货、退回和盘点沿原流程办理。</p>
        <p className={styles.qualityHelp}>仓库 {scope.warehouse_id} · 货主 {scope.owner_id} · {scope.seller_account} / {scope.marketplace}</p>
        {preview.loading && <p role="status">正在核对日报、逐规格盘点和当前余额…</p>}
        {preview.error && <StatusMessage kind="danger" title="预览读取未完成">{preview.error}</StatusMessage>}
        {value && <>
          <Table title="销售补账预览"><thead><tr><th>商品规格</th><th>来源日报</th><th>当前账面</th><th>本次变动</th><th>扣后账面</th></tr></thead><tbody>
            {value.lines.map(line => <tr key={line.sku_id}><th scope="row">{catalog.find(sku => sku.sku_id === line.sku_id)?.code || line.sku_id}</th><td>{line.report_dates.map(day => <div key={day}><LinkButton variant="quiet" to={`/review/${day}?report_type=business_report`}>{day}</LinkButton></div>)}</td><td>{line.before}</td><td>{BigInt(line.delta) > 0n ? "+" : ""}{line.delta}</td><td>{line.after}</td></tr>)}
          </tbody></Table>
          <p className={styles.qualityHelp}>合计变动 {delta > 0n ? "+" : ""}{value.inventory_delta} 件 · 补账后 {value.negative_skus} 个规格账面为负，缺口 {value.deficit_units} 件。</p>
          {!value.lines.length && <p className={styles.qualityHelp}>当前没有待补销售扣账；确认仅启用该范围的后续日报记账规则。</p>}
        </>}
        {stale && <StatusMessage kind="warning" title="依据已变化，请刷新预览后再确认" />}
      </>}
      {command.feedback}
      <div className={`${styles.actions} ${styles.qualityActions}`}>
        <Button variant="secondary" disabled={locked} onClick={close}>{completed ? "完成" : "取消"}</Button>
        {!completed && <><Button variant="secondary" disabled={locked || preview.loading} onClick={() => setRevision(v => v + 1)}>刷新预览</Button>
          <Button variant="primary" disabled={locked || !value || value.mode !== "STRICT" || rejectedBasis === value.basis} onClick={() => {
            if (value) command.submit(`/api/production/fba/daily/negative-enable?scope_id=${scope.id}`, { expected_basis: value.basis });
          }}>启用FBA账面负库存{delta < 0n ? `并补记${-delta}件` : "并确认记账"}</Button></>}
      </div>
    </div>
  </Dialog>;
}

export function FbaBookDeficits({ view, scope }: { view?: FbaInventoryView; scope: FbaScope }) {
  if (!view?.negative_balances?.length) return null;
  return <section aria-label="FBA账面缺口" className={styles.issueSummary}>
    <h3>已扣账，账面缺口</h3>
    <p className={styles.qualityHelp}>{view.negative_sku_count} 个规格账面为负 · 缺口 {view.book_deficit_units} 件。按真实收货、退回或盘点核对，不按缺口补造库存。</p>
    <Table title="负库存规格"><thead><tr><th>商品规格</th><th>合格账面</th><th>缺口</th><th>最近关联日报</th><th>记录</th></tr></thead><tbody>
      {view.negative_balances.map(row => <tr key={row.sku_id}><th scope="row">{row.seller_sku}</th><td>{row.book_units}</td><td>{row.deficit_units}</td><td>{row.report_date ? <LinkButton variant="quiet" to={`/review/${row.report_date}?report_type=business_report`}>{row.report_date}</LinkButton> : "—"}</td><td><LinkButton to={`/production/warehouses/${scope.warehouse_id}?owner=${scope.owner_id}&tab=stock&fba_sku=${row.sku_id}`}>查看流水</LinkButton></td></tr>)}
    </tbody></Table>
  </section>;
}
