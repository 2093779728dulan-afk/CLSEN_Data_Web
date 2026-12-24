import { useEffect, useState } from "react";
import { Button, FormDialog, FormField, Input, LinkButton, Select, StatusBadge, StatusMessage, Table } from "../../design-system";
import { useCommand, useLoad } from "../production/useProductionApi";
import css from "./StoreManagement.module.css";

type Binding = {
  id: string; name: string; status: string; revision: string;
  report_source_scope_id: string | null; seller_account: string | null;
  scope_count: string; binding_conflict: boolean;
};
type Store = { id: number; display_name: string; status: string; report_source_scope_id: number | null };

export type StoreBindingGuard = { open: boolean; dirty: boolean; busy: boolean; unknown: boolean };

export function StoreFbaBindings({ store, onGuardChange }: { store: Store; onGuardChange: (guard: StoreBindingGuard) => void }) {
  const [revision, setRevision] = useState(0);
  const bindings = useLoad<{ items: Binding[] }>("/api/production/fba-warehouse-bindings", revision);
  const [mode, setMode] = useState<"create" | "bind">();
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState("");
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string>();
  const [closing, setClosing] = useState(false);
  const command = useCommand<{ id: string }>(() => {
    setMode(undefined); setName(""); setChosen(""); setReason("");
    setNotice("FBA仓库绑定已保存。库存初始化和接收仍需单独办理。");
    setRevision(value => value + 1);
  });
  const locked = command.busy || command.unknown;
  const dirty = !!mode && !!(name || chosen || reason);
  useEffect(() => { onGuardChange({ open: !!mode, dirty, busy: command.busy, unknown: command.unknown }); return () => onGuardChange({ open: false, dirty: false, busy: false, unknown: false }); }, [mode, dirty, command.busy, command.unknown, onGuardChange]);
  const items = bindings.value?.items ?? [];
  const own = items.filter(item => !item.binding_conflict && item.report_source_scope_id === String(store.report_source_scope_id));
  const candidates = items.filter(item => !item.binding_conflict && item.report_source_scope_id === null && item.status === "ACTIVE" && item.seller_account === `scope:${store.report_source_scope_id}`);
  const selected = candidates.find(item => item.id === chosen);
  function close() { if (locked) return; if (dirty) setClosing(true); else setMode(undefined); }
  function submit() {
    if (!bindings.current || store.status !== "active" || store.report_source_scope_id === null) return;
    const headers = { "X-Store-Id": String(store.id) };
    if (mode === "create") command.submit("/api/production/warehouses", { name: name.trim(), type: "FBA", country: "美国", status: "ACTIVE", seller_account: `scope:${store.report_source_scope_id}`, marketplace: "US" }, "POST", headers);
    else if (selected) command.submit(`/api/production/fba-warehouse-bindings/${selected.id}`, { expected_revision: selected.revision, reason }, "PUT", headers);
  }
  return <section className={css.panel} aria-label={`${store.display_name}的FBA仓库`}>
    <header className={css.sectionHeading}><div className={css.sectionTitle}><h3>FBA仓库</h3>{bindings.value && <span>{own.length} 个绑定仓</span>}</div><div className={css.actions}>
      <Button variant="quiet" disabled={locked} onClick={() => setRevision(value => value + 1)}>刷新FBA绑定</Button>
      <Button variant="secondary" disabled={!bindings.current || locked || store.status !== "active" || !store.report_source_scope_id} onClick={() => { setNotice(undefined); setMode("bind"); }}>绑定已有FBA仓</Button>
      <Button disabled={!bindings.current || locked || store.status !== "active" || !store.report_source_scope_id} onClick={() => { setNotice(undefined); setMode("create"); }}>新增并绑定FBA仓</Button>
    </div></header>
    {bindings.error && <StatusMessage kind="danger" title="FBA绑定读取未完成">{bindings.error}。请刷新后再办理。</StatusMessage>}
    {!bindings.value && !bindings.error && <StatusMessage kind="info" title="正在读取FBA仓库" />}
    {notice && <StatusMessage kind="success" title="绑定已保存">{notice}</StatusMessage>}
    {!mode && command.feedback}
    {!store.report_source_scope_id && <StatusMessage kind="info" title="请先关联卖家来源">关联后才能明确FBA仓库归属。</StatusMessage>}
    {bindings.value && (own.length ? <Table className={css.table} aria-label={`${store.display_name}的FBA绑定列表`}><thead><tr><th>仓库名称</th><th>状态</th><th>库存接入</th><th>查看</th></tr></thead><tbody>{own.map(item => <tr key={item.id}><td>{item.name}</td><td><StatusBadge label={item.status === "ACTIVE" ? "使用中" : "已停用"} tone={item.status === "ACTIVE" ? "good" : "quiet"} /></td><td data-label="库存接入"><StatusBadge label={Number(item.scope_count) > 0 ? "已建账" : "尚未建账"} tone={Number(item.scope_count) > 0 ? "quiet" : "warn"} /></td><td><LinkButton variant="quiet" to={`/production/warehouses/${item.id}?store_id=${store.id}&tab=profile`}>查看仓库</LinkButton></td></tr>)}</tbody></Table> : <p className={css.empty}>该店尚未绑定FBA仓库。</p>)}
    {items.some(item => item.binding_conflict) && <StatusMessage kind="warning" title="存在绑定不一致的仓库">请核对原卖家来源与库存范围，不能直接覆盖历史归属。</StatusMessage>}
    <FormDialog open={!!mode} onOpenChange={open => { if (!open) close(); }} dismissDisabled={locked} title={mode === "create" ? "新增并绑定FBA仓" : "绑定已有FBA仓"} description={`绑定至${store.display_name}，不转移库存或改写历史。`} onSubmit={event => { event.preventDefault(); submit(); }} actions={<><Button variant="secondary" disabled={locked} onClick={close}>取消</Button><Button variant="primary" type="submit" loading={command.busy} disabled={locked || !bindings.current || (mode === "create" ? !name.trim() : !selected || !reason.trim())}>确认绑定</Button></>}>
      <fieldset disabled={locked || !bindings.current}>
        {mode === "create" ? <FormField label="FBA仓库名称" required><Input autoFocus required maxLength={255} value={name} onChange={event => setName(event.target.value)} placeholder="例如 广州美国FBA二仓" /></FormField> : <><FormField label="选择未绑定的FBA仓" required><Select autoFocus required disabled={!candidates.length} value={chosen} onChange={event => setChosen(event.target.value)}><option value="">{candidates.length ? "请选择仓库" : "暂无可绑定仓库"}</option>{candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></FormField>{!candidates.length && <StatusMessage kind="info" title="暂无可绑定仓库">当前没有卖家来源一致的未绑定FBA仓，可取消后选择“新增并绑定FBA仓”。</StatusMessage>}<FormField label="绑定原因" required><Input disabled={!selected} required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></FormField></>}
      </fieldset>{command.feedback}
    </FormDialog>
    <FormDialog open={closing} title="保留当前绑定填写？" onOpenChange={setClosing} actions={<><Button onClick={() => setClosing(false)}>继续填写</Button><Button variant="danger" onClick={() => { setClosing(false); setMode(undefined); setName(""); setChosen(""); setReason(""); }}>放弃填写</Button></>}><p>尚有未保存内容。</p></FormDialog>
  </section>;
}
