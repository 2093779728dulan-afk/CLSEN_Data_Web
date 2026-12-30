import { useState } from "react";
import { Button, Disclosure, FormDialog, FormField, Input, LinkButton, StatusMessage, Table } from "../../design-system";
import { returnStatusLabel, type FbaDailyIssue, type FbaScope } from "./fbaTypes";
import { useCommand, useLoad } from "./useProductionApi";
import { useProductionLeave } from "./useProductionLeave";
import { ProductionConfirmDialog } from "./ProductionConfirmDialog";
import styles from "./FbaWorkspace.module.css";

type Review = { id: string; decision: string; reason: string; revision: string; actor_id: string; created_at: string };

export function FbaReturnReview({ scope, issue, canWrite, close, saved }: {
  scope: FbaScope; issue: FbaDailyIssue; canWrite: boolean; close: () => void; saved: (decision: "NOT_RECEIVED" | "REOPEN") => void;
}) {
  const [reason, setReason] = useState("");
  const [discard, setDiscard] = useState(false);
  const [invalidated, setInvalidated] = useState(false);
  const [page, setPage] = useState(1);
  const history = useLoad<{ items: Review[]; has_more: boolean }>(`/api/production/fba/daily/return-reviews?scope_id=${scope.id}&version_id=${issue.report_version_id}&source_row=${issue.source_row}&page=${page}`, 0);
  const command = useCommand(() => { leave.allowLeave(); close(); saved(reopen ? "REOPEN" : "NOT_RECEIVED"); }, () => setInvalidated(true));
  const leave = useProductionLeave(!!reason, command.busy, command.unknown);
  const locked = command.busy || command.unknown;
  const reopen = issue.decision === "NOT_RECEIVED";
  const writable = canWrite && (reopen || issue.review_eligible);
  const ready = writable && !locked && !invalidated && !!reason.trim();
  function cancel() { if (locked) return; if (reason) setDiscard(true); else { leave.allowLeave(); close(); } }
  return <><FormDialog open title={!writable ? "退货核对记录" : reopen ? "重新列为待核" : "确认未入库"}
    description={!writable ? "查看已保存的核对依据与历史。" : reopen ? "恢复待核后可继续核实，库存不变。" : "核实这笔退货未入库后，填写依据并确认；库存不变。"}
    onOpenChange={open => { if (!open) cancel(); }} dismissDisabled={locked} closeOnOutsideClick={false}
    onSubmit={event => { event.preventDefault(); if (ready) command.submit("/api/production/fba/daily/return-reviews", {
      scope_id: scope.id, version_id: issue.report_version_id, source_row: String(issue.source_row), source_fingerprint: issue.source_fingerprint,
      expected_revision: issue.review_revision ?? "0", decision: reopen ? "REOPEN" : "NOT_RECEIVED", reason,
    }); }}
    actions={<><Button type="button" variant="secondary" disabled={locked} onClick={cancel}>取消</Button>{writable && <Button type="submit" variant="primary" disabled={!ready}>{reopen ? "确认重新待核" : "确认未入库"}</Button>}</>}>
    <div className={styles.returnSummary}><strong>{issue.seller_sku} · {issue.quantity}件</strong><span>{issue.report_date} · 原报告：{returnStatusLabel(issue.original_status)}</span></div>
    {writable && <FormField label="本次核对依据" required><Input required maxLength={2000} value={reason} disabled={locked} onChange={event => setReason(event.target.value)} /></FormField>}
    {command.feedback}
    {invalidated && <StatusMessage kind="warning" title="请关闭后刷新来源再核对">本次填写保留，不会覆盖变化后的报告或结论。</StatusMessage>}
    <Disclosure><summary>查看原报告与来源</summary><p>原状态：{issue.original_status}；原处置：{issue.original_disposition || "未提供"}</p><p>版本{issue.report_version_id} · 第{issue.source_row}行</p><LinkButton variant="quiet" to={`/review/${issue.report_date}?report_type=return_report`}>查看原退货日报</LinkButton><p>赔付或清算不代表实物入库；已有实收时，先核对原入账，避免重复入库。</p></Disclosure>
    {(history.error || !!history.value?.items.length) && <Disclosure open={!writable}><summary>核对历史</summary>
    {history.error && <StatusMessage kind="warning" title="历史记录读取失败">{history.error}</StatusMessage>}
    {!!history.value?.items.length && <Table title="退货核对历史"><thead><tr><th>修订</th><th>结论</th><th>依据</th><th>处理人</th><th>记录时间</th></tr></thead><tbody>{history.value.items.map(item => <tr key={item.id}><td>{item.revision}</td><td>{item.decision === "NOT_RECEIVED" ? "未入库" : "重新待核"}</td><td>{item.reason}</td><td>账号{item.actor_id}</td><td>{item.created_at}</td></tr>)}</tbody></Table>}
    {(page > 1 || history.value?.has_more) && <div><Button type="button" variant="quiet" disabled={locked || page === 1} onClick={() => setPage(value => value - 1)}>上一页记录</Button><Button type="button" variant="quiet" disabled={locked || !history.value?.has_more} onClick={() => setPage(value => value + 1)}>下一页记录</Button></div>}
    </Disclosure>}
  </FormDialog>{leave.prompt}<ProductionConfirmDialog open={discard} onOpenChange={setDiscard} title="放弃未保存的核对依据？"><Button onClick={() => setDiscard(false)}>继续填写</Button><Button variant="danger" onClick={() => { leave.allowLeave(); close(); }}>放弃修改</Button></ProductionConfirmDialog></>;
}
