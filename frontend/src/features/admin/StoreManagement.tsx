import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { ApiRequestError, StableOperationKeyStore, requestApi, writeApi } from "../../api/client";
import type { UserResponse } from "../../api/generated";
import { Button, Checkbox, FormDialog, Disclosure, FormField, Input, PageHeader, Select, StatusBadge, StatusMessage, Table } from "../../design-system";
import css from "./AdminAccountsView.module.css";
import layout from "./StoreManagement.module.css";
import { StoreFbaBindings, type StoreBindingGuard } from "./StoreFbaBindings";
import { StoreSetupPanel } from "./StoreSetupPanel";
import { useProductionLeave } from "../production/useProductionLeave";

type Store = {
  id: number;
  code: string;
  display_name: string;
  status: "active" | "disabled";
  revision: number;
  report_source_scope_id: number | null;
  legacy_default: number;
};
type ReportSource = { id: number; seller_account_display_name: string; marketplace_scope_code: string; store_id: number | null; store_display_name: string | null };
type StoreUser = { user_id: number; enabled: boolean; revision: number };

export function StoreManagement({ standalone = false }: { standalone?: boolean }) {
  const [unknownSave, setUnknownSave] = useState(false);
  const pendingSave = useRef<{ path: string; method: "POST" | "PUT"; body: Record<string, unknown>; message: string } | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [bindingGuard, setBindingGuard] = useState<StoreBindingGuard>({ open: false, dirty: false, busy: false, unknown: false });
  const bindingLocked = bindingGuard.open || bindingGuard.busy || bindingGuard.unknown;
  const [pendingStore, setPendingStore] = useState<string>();
  const [configured, setConfigured] = useState<boolean>();
  const [stores, setStores] = useState<Store[]>([]);
  const [sources, setSources] = useState<ReportSource[]>([]);
  const [editName, setEditName] = useState("");
  const [membersLoadedFor, setMembersLoadedFor] = useState("");
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [selected, setSelected] = useState("");
  const [members, setMembers] = useState<StoreUser[]>([]);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [scope, setScope] = useState("");
  const [legacyDefault, setLegacyDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const keys = useRef(new StableOperationKeyStore());
  const loadGeneration = useRef(0);
  const blocked = busy || unknownSave;
  const current = stores.find(store => String(store.id) === selected);
  const metadataDirty = !!(current && editName.trim() !== current.display_name || scope || creating && (code || name));
  const leave = useProductionLeave(metadataDirty || bindingGuard.dirty, busy || bindingGuard.busy, unknownSave || bindingGuard.unknown);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    const [result, accounts, reports] = await Promise.all([
      requestApi<{ items: Store[]; configured?: boolean }>("/api/admin/stores"),
      requestApi<UserResponse[]>("/api/admin/users"),
      requestApi<{ items: ReportSource[] }>("/api/admin/store-report-sources"),
    ]);
    if (generation !== loadGeneration.current) return;
    setStores(result.items);
    setConfigured(result.configured);
    setSelected(value => value || (result.items[0] ? String(result.items[0].id) : ""));
    setUsers(accounts);
    setSources(reports.items);
  }, []);
  useEffect(() => {
    const generation = loadGeneration;
    void load().catch(reason => setError(String(reason instanceof Error ? reason.message : reason)));
    return () => { generation.current++; };
  }, [load]);
  useEffect(() => {
    setMembers([]);
    setMembersLoadedFor("");
    if (!selected) return;
    const controller = new AbortController();
    void requestApi<{ items: StoreUser[] }>(`/api/admin/stores/${selected}/users`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) { setMembers(result.items); setMembersLoadedFor(selected); } })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => controller.abort();
  }, [selected]);

  useEffect(() => { setEditName(current?.display_name ?? ""); }, [selected, current?.display_name]);
  function chooseStore(value: string) {
    if (blocked || bindingLocked) return;
    if (current && editName.trim() !== current.display_name || scope) { setPendingStore(value); return; }
    setSelected(value); setNotice(undefined); setScope(""); setLegacyDefault(false);
  }

  async function save(path: string, method: "POST" | "PUT", body: Record<string, unknown>, message: string) {
    if (busy) return false;
    setBusy(true); setUnknownSave(false); setError(undefined); setNotice(undefined);
    pendingSave.current = { path, method, body, message };
    const operationKey = keys.current.forCommand(path, path, body);
    let saved = false;
    try {
      await writeApi(path, { method, body, operationKey });
      keys.current.complete(path, operationKey);
      saved = true; pendingSave.current = undefined;
      if (path === "/api/admin/stores" && method === "POST") { setCreating(false); setCode(""); setName(""); }
      setNotice(message);
      await load();
      if (selected) {
        const result = await requestApi<{ items: StoreUser[] }>(`/api/admin/stores/${selected}/users`);
        setMembers(result.items);
        setMembersLoadedFor(selected);
      }
    } catch (reason) {
      if (!saved && (!(reason instanceof ApiRequestError) || reason.status >= 500)) setUnknownSave(true);
      else pendingSave.current = undefined;
      setError(`${saved ? "保存已成功，刷新未完成，请刷新查看：" : ""}${reason instanceof Error ? reason.message : String(reason)}`); }
    finally { setBusy(false); }
    return saved;
  }

  function create(event: FormEvent) {
    event.preventDefault();
    void save("/api/admin/stores", "POST", { code, display_name: name }, "店铺已创建，请关联卖家来源并设置账号访问。").then(saved => { if (saved) { setCreating(false); setCode(""); setName(""); } });
  }

  const saveFeedback = error && <StatusMessage kind={unknownSave ? "warning" : "danger"} title={unknownSave ? "保存结果待核实，已锁定当前输入" : "操作未完成"} action={unknownSave && <Button disabled={busy} onClick={() => { const original = pendingSave.current; if (original) void save(original.path, original.method, original.body, original.message); }}>重发原操作</Button>}>{error}</StatusMessage>;
  const pageActions = <div className={layout.actions}><Button disabled={blocked || bindingLocked} onClick={() => { void load().catch(reason => setError(String(reason))); }} variant="secondary">刷新店铺</Button><Button disabled={blocked || bindingLocked} onClick={() => setCreating(true)}>新增店铺</Button></div>;
  return <section className={`${css.accounts} ${layout.management}`} aria-label="店铺管理">
    <div className={layout.pageHeading}>{standalone ? <PageHeader title="店铺管理" actions={pageActions} /> : <div className={css.heading}><h2>店铺管理</h2>{pageActions}</div>}</div>
    {!creating && saveFeedback}
    {notice && <StatusMessage kind="success" title="操作结果">{notice}</StatusMessage>}
    <FormDialog open={creating} onOpenChange={setCreating} dismissDisabled={blocked} title="新增店铺" onSubmit={create} actions={<><Button disabled={blocked} onClick={() => setCreating(false)}>取消</Button><Button variant="primary" type="submit" disabled={blocked} loading={busy}>创建店铺</Button></>}>{saveFeedback}
      <fieldset disabled={blocked}>
        <FormField label="固定编码" required><Input autoFocus value={code} onChange={event => setCode(event.target.value)} required pattern="[a-z][a-z0-9_-]*" maxLength={64} placeholder="例如 guangzhou" /></FormField>
        <FormField label="店铺名称" required><Input value={name} onChange={event => setName(event.target.value)} required maxLength={255} placeholder="例如 广州店" /></FormField>
      </fieldset>
      <p className={css.hint}>创建店铺只增加管理资料。旧报表、库存和单据不会自动迁入，新店也不会自动获得旧店数据。</p>
    </FormDialog>
    <div className={layout.layout}><aside className={layout.list} aria-label="店铺列表"><header><h2>店铺</h2>{stores.length > 0 && <span>{stores.length} 家</span>}</header>{stores.map(store => <Button variant="quiet" key={store.id} disabled={blocked || bindingLocked} aria-pressed={selected === String(store.id)} onClick={() => chooseStore(String(store.id))}><strong>{store.display_name}</strong><small>{store.status === "active" ? "使用中" : "已停用"} · {store.report_source_scope_id ? "已关联卖家" : "卖家来源待配置"}</small></Button>)}{!stores.length && <p className={layout.empty}>{error ? "店铺资料读取未完成" : "暂无店铺资料"}</p>}</aside>
    <div className={layout.detail}>{current && <>
      <section className={`${layout.panel} ${layout.profilePanel}`} aria-label="店铺基本资料">
      <header className={layout.storeHeading}><div><h2>{current.display_name}</h2><StatusBadge label={current.status === "active" ? "使用中" : "已停用"} tone={current.status === "active" ? "good" : "quiet"} /></div><Button disabled={blocked} variant="quiet" onClick={() => { void save(`/api/admin/stores/${current.id}`, "PUT", { display_name: current.display_name, status: current.status === "active" ? "disabled" : "active", expected_revision: current.revision }, "店铺状态已更新，历史资料保留。"); }}>{current.status === "active" ? "停用店铺" : "启用店铺"}</Button></header>
      <dl className={layout.identity}><div><dt>店铺编码</dt><dd>{current.code}</dd></div><div><dt>卖家来源</dt><dd>{sources.find(source => source.id === current.report_source_scope_id)?.seller_account_display_name ?? "未关联"}</dd></div></dl>
      <form className={layout.nameForm} onSubmit={event => { event.preventDefault(); void save(`/api/admin/stores/${current.id}`, "PUT", { display_name: editName, status: current.status, expected_revision: current.revision }, "店铺名称已保存，固定身份与历史保持。"); }}>
        <FormField label="店铺名称"><Input required maxLength={255} disabled={blocked} value={editName} onChange={event => setEditName(event.target.value)} /></FormField>
        <div className={css.actions}><Button disabled={blocked || editName.trim() === current.display_name} type="submit">保存名称</Button></div>
      </form></section>
      <StoreFbaBindings key={current.id} store={current} onGuardChange={setBindingGuard} />
      <Disclosure className={layout.disclosure}><summary>账号访问</summary><p className={css.hint}>角色沿用账号统一设置，这里仅控制能否访问该店。</p><Table className={css.ledger}><thead><tr><th>账号</th><th>店铺权限</th><th>操作</th></tr></thead><tbody>{users.map(user => {
        const member = members.find(item => item.user_id === user.id);
        return <tr key={user.id}><td>{user.display_name}（{user.username}）</td><td>{membersLoadedFor !== selected ? "加载中" : member?.enabled ? "已授权" : "未授权"}</td><td><Button disabled={blocked || membersLoadedFor !== selected} variant="quiet" onClick={() => { void save(`/api/admin/stores/${current.id}/users/${user.id}`, "PUT", { enabled: !member?.enabled, expected_revision: member?.revision ?? 0 }, "店铺权限已更新，后续请求将重新核对权限。"); }}>{member?.enabled ? "撤销" : "授权"}</Button></td></tr>;
      })}</tbody></Table></Disclosure>
      {!current.report_source_scope_id && <form className={css.createForm} onSubmit={event => { event.preventDefault(); void save(`/api/admin/stores/${current.id}/report-scope`, "POST", { report_source_scope_id: Number(scope), legacy_default: legacyDefault }, "来源关联已保存。原来源ID与历史保持，关联不能覆盖。"); }}>
        <h3>关联已确认日报来源</h3>
        <FormField label="已确认的日报来源"><Select value={scope} required disabled={blocked} onChange={event => setScope(event.target.value)}><option value="">请选择来源</option>{sources.map(source => <option value={source.id} key={source.id} disabled={source.store_id !== null}>{source.seller_account_display_name} · {source.marketplace_scope_code}{source.store_display_name ? `（已关联${source.store_display_name}）` : ""}</option>)}</Select></FormField>
        <Checkbox checked={legacyDefault} disabled={blocked} onChange={event => setLegacyDefault(event.target.checked)} label="已核对：此店铺承接未传店铺的旧客户端路径" />
        <p className={css.hint}>请选择已确认的卖家来源。关联保留原来源与数据版本，不能覆盖已有归属。新卖家尚无来源时，应先完成来源确认。</p>
        <div className={css.actions}><Button type="submit" disabled={blocked} loading={busy}>确认关联来源</Button></div>
      </form>}
    </>}</div></div>
    {!!stores.length && <Disclosure className={layout.disclosure}><summary>国内仓使用范围</summary><WarehouseAccessSettings stores={stores} /></Disclosure>}
    <FormDialog open={pendingStore !== undefined} onOpenChange={open => { if (!open) setPendingStore(undefined); }} title="保留当前店铺填写？" actions={<><Button onClick={() => setPendingStore(undefined)}>继续填写</Button><Button variant="danger" onClick={() => { setSelected(pendingStore ?? ""); setPendingStore(undefined); setScope(""); setLegacyDefault(false); }}>放弃并切换</Button></>}><p>当前店铺尚有未保存内容。</p></FormDialog>
    {configured === false && <StoreSetupPanel stores={stores} onEnabled={async () => { await load(); window.location.reload(); }} />}
    {leave.prompt}
  </section>;
}

export function StoreManagementPage() {
  return <main id="main-content" className={layout.workspace}><StoreManagement standalone /></main>;
}

type WarehouseAccess = { id: string; name: string; revision: string; store_use_mode: "ALL" | "SELECTED"; store_ids: string[] };

function WarehouseAccessSettings({ stores }: { stores: Store[] }) {
  const [warehouses, setWarehouses] = useState<WarehouseAccess[]>([]);
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState<"ALL" | "SELECTED">("ALL");
  const [ids, setIds] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const keys = useRef(new StableOperationKeyStore());
  const current = warehouses.find(item => item.id === selected);
  useEffect(() => {
    const controller = new AbortController();
    void requestApi<{ items: WarehouseAccess[] }>("/api/production/warehouse-access", { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setWarehouses(result.items); })
      .catch(value => { if (!controller.signal.aborted) setError(value instanceof Error ? value.message : String(value)); });
    return () => controller.abort();
  }, []);
  function choose(value: string) {
    const item = warehouses.find(row => row.id === value);
    setSelected(value); setMode(item?.store_use_mode ?? "ALL"); setIds(item?.store_ids ?? []); setReason(""); setError(undefined); setNotice(undefined);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!current || busy) return;
    const path = `/api/production/warehouse-access/${current.id}`;
    const body = { expected_revision: current.revision, reason, store_use_mode: mode, store_ids: mode === "ALL" ? [] : ids };
    const operationKey = keys.current.forCommand(path, path, body);
    setBusy(true); setError(undefined); setNotice(undefined);
    try {
      const result = await writeApi<WarehouseAccess>(path, { method: "PUT", body: { ...body, operation_token: operationKey }, operationKey });
      keys.current.complete(path, operationKey);
      setWarehouses(rows => rows.map(item => item.id === result.id ? result : item));
      setMode(result.store_use_mode); setIds(result.store_ids); setReason("");
      setNotice("仓库使用范围已保存，共同库存和历史单据保持。");
    } catch (value) { setError(value instanceof Error ? value.message : String(value)); }
    finally { setBusy(false); }
  }
  return <section aria-label="国内仓可用店铺" className={css.createForm}>
    <h2>国内仓可用店铺</h2>
    <p>这里仅管理仓库使用权限；库存和单据仍按当前店铺权限读取。指定店铺为空时无人可用，管理员可在这里恢复。</p>
    {error && <StatusMessage kind="danger" title="仓库设置未完成">{error}</StatusMessage>}
    {notice && <StatusMessage kind="success" title="仓库设置已保存">{notice}</StatusMessage>}
    <FormField label="设置国内仓"><Select value={selected} disabled={busy} onChange={event => choose(event.target.value)}><option value="">请选择国内仓</option>{warehouses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></FormField>
    {current && <form onSubmit={event => { void save(event); }}><fieldset disabled={busy} className={css.fields}>
      <FormField label="国内仓使用范围"><Select value={mode} onChange={event => setMode(event.target.value as "ALL" | "SELECTED")}><option value="ALL">全部店铺可用</option><option value="SELECTED">指定店铺可用</option></Select></FormField>
      {mode === "SELECTED" && <div>{stores.map(store => <Checkbox key={store.id} label={`${store.display_name}${store.status === "disabled" ? "（已停用）" : ""}`} checked={ids.includes(String(store.id))} onChange={event => setIds(values => event.target.checked ? [...values, String(store.id)] : values.filter(id => id !== String(store.id)))} />)}</div>}
      <FormField label="仓库范围修改原因"><Input required value={reason} onChange={event => setReason(event.target.value)} maxLength={2000} /></FormField>
      <Button type="submit" disabled={busy || !reason.trim()} loading={busy}>保存仓库使用范围</Button>
    </fieldset></form>}
  </section>;
}
