import { FbaReturnReview } from "./FbaReturnReview";
import { useBusinessToday } from "./workbenchDate";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { Button, Dialog, Disclosure, FormField, Input, LinkButton, Pagination, StatusMessage, Table, Toast, ToastProvider } from "../../design-system";
import { useCommand } from "./useProductionApi";
import { useProductionLeave } from "./useProductionLeave";
import { fbaReasons, returnStatusLabel, type FbaReason, type FbaDailyIssue, type FbaScope, type FbaState } from "./fbaTypes";
import { FbaSalesAccounting, FbaBookDeficits } from "./FbaSalesAccounting";
import { FbaStocktake } from "./FbaStocktake";
import { FbaClassification } from "./FbaClassification";
import { InventoryCountExchange } from "./InventoryCountExchange";
import type { Sku } from "./types";
import styles from "./FbaWorkspace.module.css";

const api = "/api/production/fba";

export function FbaDailyUpdate({ data, scope, catalog, saved, canWrite, actions, showStatus = false }: {
  data: FbaState; scope: FbaScope; catalog: Sku[]; saved: () => void; canWrite: boolean; actions: ReactNode; showStatus?: boolean;
}) {
  const [returnReview, setReturnReview] = useState<FbaDailyIssue>();
  const [returnNotice, setReturnNotice] = useState<{ sku: string; decision: "NOT_RECEIVED" | "REOPEN" }>();
  const [accounting, setAccounting] = useState(false);
  const [accountingGuard, setAccountingGuard] = useState({ dirty: false, busy: false, unknown: false });
  const [quality, setQuality] = useState(false);
  const [stocktake, setStocktake] = useState(false);
  const [stocktakeSku, setStocktakeSku] = useState<string>();
  const [countGuard, setCountGuard] = useState({ dirty: false, busy: false, unknown: false });
  const [syncIssues, setSyncIssues] = useState<FbaDailyIssue[]>([]);
  const [syncComplete, setSyncComplete] = useState(false);
  const [qualityGuard, setQualityGuard] = useState({ dirty: false, busy: false, unknown: false });
  const [classificationGuard, setClassificationGuard] = useState({ dirty: false, busy: false, unknown: false });
  const [exchangeGuard, setExchangeGuard] = useState({ dirty: false, busy: false, unknown: false });
  const { registerSensitivePurge } = useAuthzGeneration();
  useEffect(() => registerSensitivePurge(() => {
    setReturnNotice(undefined); setReturnReview(undefined); setSyncIssues([]); setSyncComplete(false); setQuality(false); setStocktake(false); setAccounting(false); setAccountingGuard({ dirty: false, busy: false, unknown: false });
  }), [registerSensitivePurge]);
  const daily = data.daily?.[scope.id];
  const sync = useCommand<FbaState | { updated: FbaState; issues: FbaDailyIssue[] }>(result => {
    // The original Java command receipt returns inventory state directly.
    const issues = "issues" in result ? result.issues : [];
    setSyncIssues(issues);
    setSyncComplete(issues.length === 0);
    saved();
  });
  const leave = useProductionLeave(qualityGuard.dirty || classificationGuard.dirty || countGuard.dirty || exchangeGuard.dirty, accountingGuard.busy || sync.busy || qualityGuard.busy || classificationGuard.busy || countGuard.busy || exchangeGuard.busy, accountingGuard.unknown || sync.unknown || qualityGuard.unknown || classificationGuard.unknown || countGuard.unknown || exchangeGuard.unknown);
  return <ToastProvider>
    {leave.prompt}
    {!showStatus && <><div className={styles.balanceToolbar}>
      <h2>系统账面库存</h2>
      <div className={styles.balanceActions}>
      <InventoryCountExchange key={`${scope.warehouse_id}:${scope.owner_id}`} warehouse={scope.warehouse_id} owner={scope.owner_id} canWrite={canWrite} saved={saved} onGuard={setExchangeGuard} />
      {canWrite && <><Button variant="secondary" onClick={() => {setStocktakeSku(undefined);setStocktake(true);}}>调整库存</Button><Button variant="secondary" onClick={() => setQuality(true)}>调整可售状态</Button></>}
      {actions}
      </div>
    </div>
    <FbaClassification data={data} scope={scope} catalog={catalog} canWrite={canWrite} saved={saved} onGuard={setClassificationGuard} /></>}
    {showStatus && <section className={`${styles.workspace} ${styles.dailyUpdate}`} aria-label="库存更新">
      <header className={styles.updateHeader}><h2>库存更新</h2></header>
      {sync.feedback}
      {syncComplete && <StatusMessage kind={daily?.issues.length ? "warning" : "success"} title={daily?.issues.length ? "已核对，仍有待处理记录" : "库存同步已完成"} />}
      <FbaBookDeficits view={data.inventory_view?.[scope.id]} scope={scope} />
      <DailyIssues review={setReturnReview} key={scope.id} issues={daily?.issues ?? syncIssues} canWrite={canWrite} count={sku => {setStocktakeSku(sku);setStocktake(true);}} />
      {daily && daily.report_count > 0 && !daily.issues.length && <StatusMessage kind="success" title="没有待处理记录">已处理的退货和历史资料可在下方查看。</StatusMessage>}
      {daily && !daily.report_count && <StatusMessage kind="info" title="尚无已发布日报">先在数据审核中导入并发布本店日报，再核对库存更新。</StatusMessage>}
      {!!daily?.reviewed_returns?.length && <Disclosure className={styles.updateDetails}><summary>已处理的退货（{daily.reviewed_returns.length}）</summary><Table title="退货处理记录"><thead><tr><th>商品</th><th>结论</th><th>操作</th></tr></thead><tbody>{daily.reviewed_returns.map(issue => <tr key={`${issue.report_version_id}:${issue.source_row}`}><th>{issue.seller_sku}<p className={styles.returnMeta}>{issue.quantity}件 · {issue.report_date}</p></th><td>未入库</td><td><Button variant="quiet" onClick={() => setReturnReview(issue)}>{canWrite ? "查看或重新待核" : "查看核对记录"}</Button></td></tr>)}</tbody></Table></Disclosure>}
      {!!daily?.covered_issues?.length && <Disclosure className={styles.updateDetails}><summary>已覆盖的历史资料（{daily.covered_issues.length}）</summary>
        <p>已由后续结存覆盖，不重复入库；原始资料保留。</p>
        <Table title="已覆盖的历史资料"><thead><tr><th>商品</th><th>原始问题</th><th>结存日期</th><th>来源</th></tr></thead><tbody>
          {daily.covered_issues.map((issue,index) => <tr key={index}><th scope="row">{issue.seller_sku}</th><td>{issue.message}</td><td>{issue.snapshot_on}</td><td><IssueSources issue={issue} />{((canWrite && issue.review_eligible) || Number(issue.review_revision) > 0) && <Button variant="quiet" onClick={() => setReturnReview(issue)}>{canWrite && issue.review_eligible ? "确认未入库" : "查看核对记录"}</Button>}</td></tr>)}
        </tbody></Table>
      </Disclosure>}
      <div className={styles.updateTools}>
        <Disclosure><summary>日报同步信息</summary>{daily && daily.report_count > 0 && <p>日报销售 {daily.sales_units} 件 · 最近报告 {daily.latest_report_on}</p>}<LinkButton to="/ledger/published-details">查看已发布日报</LinkButton></Disclosure>
        {canWrite && <Button variant="secondary" disabled={sync.busy || sync.unknown} onClick={() => {
          if (scope.sales_accounting_mode !== "FBA_REPORT_BOOK" && daily?.issues.some(issue => issue.code === "sales_stock_shortage")) { setAccounting(true); return; }
          setSyncComplete(false); setSyncIssues([]); sync.submit(`${api}/daily/sync?scope_id=${scope.id}`, {});
        }}>重试库存更新</Button>}
      </div>
    </section>}
    {returnReview && <FbaReturnReview scope={scope} issue={returnReview} canWrite={canWrite} close={() => setReturnReview(undefined)} saved={decision => { setReturnNotice({ sku: returnReview.seller_sku || "该笔退货", decision }); saved(); }} />}
    {accounting && canWrite && <FbaSalesAccounting open close={() => setAccounting(false)} scope={scope} catalog={catalog} saved={saved} onGuard={setAccountingGuard} />}
    <FbaStocktake open={stocktake} close={() => setStocktake(false)} data={data} scope={scope} catalog={catalog} saved={saved} onGuard={setCountGuard} initialSku={stocktakeSku} />
    <FbaQuality open={quality} close={() => setQuality(false)} data={data} scope={scope} catalog={catalog} saved={saved} onGuard={setQualityGuard} />
    <Toast kind="success" open={!!returnNotice} onOpenChange={open => { if (!open) setReturnNotice(undefined); }} title={returnNotice?.decision === "REOPEN" ? "已重新列为待核" : "已记录未入库"}>{returnNotice?.sku} · 库存变化0件</Toast>
  </ToastProvider>;
}

function DailyIssues({issues,canWrite,count,review}:{issues:FbaDailyIssue[];canWrite:boolean;count:(sku?:string)=>void;review:(issue:FbaDailyIssue)=>void}) {
  const [page,setPage]=useState(1); const [query,setQuery]=useState("");
  const groups=useMemo(()=>{
    const result=new Map<string,{sku:string;message:string;records:FbaDailyIssue[]}>();
    for(const issue of issues){
      const key=JSON.stringify([issue.sku_id||issue.seller_sku||"",issue.code||issue.label]);
      const group=result.get(key)||{sku:issue.seller_sku||"",message:issue.message||issue.label,records:[]};
      group.records.push(issue); result.set(key,group);
    }
    return [...result.entries()];
  },[issues]);
  if(!issues.length)return null;
  const filtered=groups.filter(([,group])=>(group.sku+" "+group.message).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const pages=Math.max(1,Math.ceil(filtered.length/20)),current=Math.min(page,pages);
  const hasStockAmounts=groups.some(([,group])=>group.records.some(item=>item.pending_units!==undefined || item.available_units!==undefined || item.shortage_units!==undefined));
  return <section className={styles.issueSummary} aria-label="库存待核">
    <h3>待处理 {issues.length} 条 · {groups.length} 组</h3>
    <p>{issues.some(issue=>issue.code==="return_status") ? "逐笔核对退货；确认未入库只保存结论，库存不变。" : "按下面的提示处理当前问题，再重新同步日报。"}</p>
    {(groups.length>5 || query) && <Input type="search" aria-label="查找待处理SKU或问题" placeholder="SKU、问题" value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}}/>}<Table className={`${styles.issueTable} ${!hasStockAmounts ? styles.returnTasks : ""}`} aria-label="日报待处理项目"><thead><tr><th>商品</th><th>需要处理</th>{hasStockAmounts && <><th>待扣</th><th>账面</th><th>缺口</th></>}<th>下一步</th></tr></thead><tbody>
      {filtered.slice((current-1)*20,current*20).map(([key,group])=><tr key={key}><th scope="row">{group.sku}{group.records.length===1 && group.records[0]?.quantity && <p className={styles.returnMeta}>{group.records[0].quantity}件</p>}</th><td>{group.records[0]?.code==="return_status" && group.records[0]?.original_status ? <>{[...new Set(group.records.map(item=>returnStatusLabel(item.original_status)))].join("、")}<p className={styles.returnMeta}>核对是否有本仓实收</p></> : group.message}<div className={styles.returnMeta}>{group.records.map((record,index)=><IssueSources key={index} issue={record}/>)}</div></td>{hasStockAmounts && <><td>{group.records[0]?.pending_units ?? "—"}</td><td>{group.records[0]?.available_units ?? "—"}</td><td>{group.records[0]?.shortage_units ?? "—"}</td></>}<td>{group.records.filter(item => (canWrite && item.review_eligible) || Number(item.review_revision) > 0).map(item => <Button key={`${item.report_version_id}:${item.source_row}`} variant={canWrite && item.review_eligible ? "primary" : "quiet"} onClick={() => review(item)}>{group.records.length>1 ? `${item.report_date || ""}第${item.source_row}行 · ` : ""}{canWrite && item.review_eligible ? "核对退货" : "查看核对记录"}</Button>)}{group.records[0]?.code === "return_status" && !group.records.some(item=>(canWrite && item.review_eligible) || Number(item.review_revision)>0) && <p className={styles.returnMeta}>{canWrite ? "先核实实收及原入账记录" : "请由有权限的管理员核对"}</p>}{canWrite && group.records[0]?.code === "sales_stock_shortage" && <Button variant="quiet" onClick={() => count(group.records[0]?.sku_id ?? undefined)}>核对库存</Button>}</td></tr>)}
    </tbody></Table>{pages>1 && <Pagination page={current} totalItems={filtered.length} totalPages={pages} onPageChange={setPage} itemLabel="组"/>}
  </section>;
}
function IssueSources({issue}:{issue:FbaDailyIssue}) {
  const reports=issue.reports ?? (issue.report_date ? [{report_date:issue.report_date,version_id:issue.report_version_id,source_row:issue.source_row}] : []);
  return <>{reports.length ? reports.map((report,index)=><div key={index}><LinkButton variant="quiet" to={`/review/${report.report_date}?report_type=${issue.code?.startsWith("sales_") ? "business_report" : "return_report"}`}>{report.report_date}{report.source_row ? ` · 第${report.source_row}行` : ""}</LinkButton></div>) : <span>{issue.message ? issue.label : "—"}</span>}</>;
}

function FbaQuality({ open, close, data, scope, catalog, saved, onGuard }: {
  open: boolean; close: () => void; data: FbaState; scope: FbaScope; catalog: Sku[]; saved: () => void;
  onGuard: (guard: {dirty:boolean;busy:boolean;unknown:boolean}) => void;
}) {
  const [target, setTarget] = useState<"DEFECTIVE" | "QUALIFIED">("DEFECTIVE");
  const today = useBusinessToday();
  const [values, setValues] = useState<Record<string, string>>({});
  const [allocations, setAllocations] = useState<Record<string, Partial<Record<FbaReason, string>>>>({});
  const [defaultReason, setDefaultReason] = useState<FbaReason>("WAREHOUSE_DAMAGED");
  const [overrides, setOverrides] = useState<Record<string, FbaReason>>({});
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const [attempted, setAttempted] = useState(false);
  const command = useCommand<FbaState>(() => { setValues({}); setAllocations({}); setOverrides({}); setReason(""); setQuery(""); setAttempted(false); close(); saved(); });
  const restoring = target === "QUALIFIED";
  const summary = data.classification_summary?.[scope.id];
  const unavailable = summary?.ready === false;
  const quantityLabel = restoring ? "本次恢复数量" : "本次标记数量";
  const rows = data.identities.filter(item => item.scope_id === scope.id && BigInt(restoring ? item.unsellable : item.sellable) > 0n).map(item => {
    const label = catalog.find(sku => sku.sku_id === item.sku_id)?.code || item.seller_sku;
    const sources = new Map<FbaReason, bigint>();
    for (const part of summary?.items || []) if (part.sku_id === item.sku_id) sources.set(part.reason_code, (sources.get(part.reason_code) || 0n) + BigInt(part.units));
    if (!summary && BigInt(item.unsellable) > 0n) sources.set("UNCLASSIFIED", BigInt(item.unsellable));
    const multiple = restoring && sources.size > 1;
    const parts = [...sources].map(([code, available]) => {
      const value = allocations[item.sku_id]?.[code] || "";
      const units = /^[1-9][0-9]*$/.test(value) ? BigInt(value) : 0n;
      const error = !value ? "" : !units ? "请输入大于0的整数" : units > available ? `最多可恢复${available}件` : "";
      return { code, available, value, units, error };
    });
    const value = values[item.sku_id] || "";
    const units = multiple ? parts.reduce((sum, part) => sum + part.units, 0n) : /^[1-9][0-9]*$/.test(value) ? BigInt(value) : 0n;
    const available = BigInt(restoring ? item.unsellable : item.sellable);
    const error = multiple ? parts.find(part => part.error)?.error || "" : !value ? "" : !units ? "请输入大于0的整数" : units > available ? `最多可${restoring ? "恢复" : "标记"}${available}件` : "";
    const code = overrides[item.sku_id] || defaultReason;
    return { item, label, value, units, error, code, sources, multiple, parts };
  });
  const lines = rows.filter(row => row.units > 0n && !row.error).map(row => ({ sku_id: row.item.sku_id, units: row.units.toString(),
    ...(restoring ? { reason_allocations: row.multiple ? row.parts.filter(part => part.units > 0n).map(part => ({ reason_code: part.code, units: part.units.toString() })) : [...row.sources.keys()].map(code => ({ reason_code: code, units: row.units.toString() })) } : { reason_code: row.code }),
  }));
  const invalid = rows.some(row => !!row.error);
  const needsNote = !restoring && rows.some(row => row.units > 0n && row.code === "OTHER");
  const total = lines.reduce((sum, line) => sum + BigInt(line.units), 0n).toLocaleString("zh-CN");
  const confirmLabel = lines.length ? `确认${restoring ? "恢复" : "标记"}${total}件${restoring ? "可售" : "不可售"}` : `确认${restoring ? "恢复可售" : "标记不可售"}`;
  const visibleRows = rows.filter(row => `${row.label} ${row.item.seller_sku}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const hiddenFilled = rows.filter(row => row.units > 0n && !visibleRows.includes(row)).length;
  const dirty = Object.values(values).some(Boolean) || Object.values(allocations).some(parts => Object.values(parts).some(Boolean)) || !!reason;
  useEffect(() => { onGuard({dirty:open && dirty,busy:command.busy,unknown:command.unknown}); }, [open,dirty,command.busy,command.unknown,onGuard]);
  const disabled = command.busy || command.unknown;
  return <Dialog open={open} title="调整可售状态" size="large" dismissDisabled={disabled} closeOnOutsideClick={false} onOpenChange={value => { if (!value) close(); }}>
    <form className={`${styles.workspace} ${styles.qualityForm}`} onSubmit={event => {
      event.preventDefault(); setAttempted(true);
      if (!lines.length || invalid || needsNote && !reason.trim() || unavailable) {
        const form = event.currentTarget;
        if (invalid) setQuery("");
        requestAnimationFrame(() => {
          const input = form.querySelector<HTMLElement>('[aria-invalid="true"]') || form.querySelector<HTMLElement>('input[inputmode="numeric"]');
          input?.scrollIntoView?.({ block: "center" }); input?.focus();
        });
        return;
      }
      command.submit(`${api}/commands/quality`, { scope_id: scope.id, expected_revision: scope.revision,
        from_quality: restoring ? "DEFECTIVE" : "QUALIFIED", target_quality: target, lines, business_date: today(), reason: reason.trim() || "人工核对FBA库存状态" });
    }}>
      <div className={styles.qualityModes} role="group" aria-label="可售状态操作">
        {([["DEFECTIVE", "标记不可售"], ["QUALIFIED", "恢复可售"]] as const).map(([value, label]) => <Button key={value} variant="quiet" aria-pressed={target === value} disabled={disabled} onClick={() => {
          if (target === value) return;
          setTarget(value); setValues({}); setAllocations({}); setQuery(""); setAttempted(false);
        }}>{label}</Button>)}
      </div>
      {unavailable && <StatusMessage kind="danger" title={summary.issue || "分类数据需要核对"} />}
      <div className={styles.classificationFilters}>
        <Input type="search" aria-label="查找要调整的商品" placeholder="搜索款号、颜色或尺码" value={query} onChange={event => setQuery(event.target.value)} />
        {!restoring && <FormField label="统一原因"><select disabled={disabled} value={defaultReason} onChange={event => setDefaultReason(event.target.value as FbaReason)}>{Object.entries(fbaReasons).filter(([code]) => code !== "UNCLASSIFIED").map(([code, label]) => <option value={code} key={code}>{label}</option>)}</select></FormField>}
      </div>
      <div className={`${styles.scroll} ${styles.qualityTableScroll}`}><table className={`${styles.table} ${styles.qualityTable}`} aria-label="商品可售状态调整"><thead><tr><th>商品规格</th><th>可售</th><th>不可售</th><th>{quantityLabel}</th><th>原因</th></tr></thead><tbody>{visibleRows.map(({ item, label, value, units, error, code, sources, multiple, parts }) => <tr key={item.sku_id}>
        <th scope="row">{label}</th><td>{item.sellable}</td><td>{item.unsellable}</td>
        <td>{multiple ? <div className={styles.reasonAllocations}>{parts.map(part => <label key={part.code}>{fbaReasons[part.code]} <span>余{part.available.toString()}</span><Input aria-label={`${item.seller_sku} ${fbaReasons[part.code]}恢复数量`} aria-invalid={!!part.error} inputMode="numeric" placeholder="件数" disabled={disabled} value={part.value} onChange={event => setAllocations(previous => ({ ...previous, [item.sku_id]: { ...previous[item.sku_id], [part.code]: event.target.value } }))} />{part.error && <span className={styles.fieldError}>{part.error}</span>}</label>)}</div> : <Input aria-label={`${item.seller_sku} ${quantityLabel}`} aria-invalid={!!error} aria-describedby={error ? `quality-error-${item.sku_id}` : undefined} inputMode="numeric" placeholder="件数" disabled={disabled} value={value} onChange={event => setValues(previous => ({ ...previous, [item.sku_id]: event.target.value }))} />}
          {error && !multiple && <span id={`quality-error-${item.sku_id}`} className={styles.fieldError}>{error}</span>}
          {units > 0n && !error && <span className={styles.qualityPreview}>调整后 可售{(BigInt(item.sellable) + (restoring ? units : -units)).toString()} · 不可售{(BigInt(item.unsellable) + (restoring ? -units : units)).toString()}</span>}
        </td>
        <td>{restoring ? multiple ? "分别填写恢复量" : fbaReasons[[...sources.keys()][0] || "UNCLASSIFIED"] : <select aria-label={`${item.seller_sku} 不可售原因`} disabled={disabled} value={overrides[item.sku_id] || ""} onChange={event => setOverrides(previous => { const next = { ...previous }; if (event.target.value) next[item.sku_id] = event.target.value as FbaReason; else delete next[item.sku_id]; return next; })}><option value="">统一 · {fbaReasons[code]}</option>{Object.entries(fbaReasons).filter(([key]) => key !== "UNCLASSIFIED").map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>}</td>
      </tr>)}{!visibleRows.length && <tr><td colSpan={5}>{query.trim() ? "没有匹配的商品规格" : restoring ? "当前没有需要恢复可售的商品" : "当前没有可标记为不可售的商品"}</td></tr>}</tbody></table></div>
      <FormField label={needsNote ? "其他原因说明" : "备注（可选）"}><Input aria-invalid={attempted && needsNote && !reason.trim()} disabled={disabled} placeholder={restoring ? "例如 已检查合格" : "补充说明"} value={reason} onChange={event => setReason(event.target.value)} /></FormField>
      {attempted && (!lines.length || invalid || needsNote && !reason.trim()) && <StatusMessage kind="danger" title={needsNote && !reason.trim() ? "请填写其他原因说明" : "请核对商品数量"} />}
      {command.feedback}
      {invalid && rows.some(row => row.error && !visibleRows.includes(row)) && <Button variant="quiet" onClick={() => {setQuery("");requestAnimationFrame(() => document.querySelector<HTMLElement>('[role="dialog"] [aria-invalid="true"]')?.focus());}}>查看数量错误</Button>}
      <div className={`${styles.actions} ${styles.qualityActions}`}>
        <span aria-live="polite">{lines.length ? `${lines.length}个规格 · 共${total}件` : "填写本次需要处理的件数"}{hiddenFilled > 0 && ` · 筛选外已填${hiddenFilled}项`}</span>
        <div className={styles.actions}><Button disabled={disabled} onClick={close}>取消</Button><Button type="submit" variant="primary" disabled={disabled || invalid || unavailable}>{confirmLabel}</Button></div>
      </div>
    </form>
  </Dialog>;
}
