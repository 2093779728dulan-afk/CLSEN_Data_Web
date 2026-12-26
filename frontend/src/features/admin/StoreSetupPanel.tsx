import { useMemo, useRef, useState } from "react";

import { ApiRequestError, StableOperationKeyStore, writeApi } from "../../api/client";
import { Button, Checkbox, Disclosure, FormDialog, FormField, Input, Pagination, Select, StatusMessage, Table } from "../../design-system";
import css from "./AdminAccountsView.module.css";
import { useProductionLeave } from "../production/useProductionLeave";

type Store = { id: number; display_name: string; status: string };
type Item = { sku_id: number; style_code: string; internal_display_sku: string | null; standard_color: string; standard_size: string; attribution: string | null; after: { store_id: number | null; attribution: string } };
type Preview = { digest: string; items: Item[]; blockers: string[]; account_count: number; default_store_id: number | null };

export function StoreSetupPanel({ stores, onEnabled }: { stores: Store[]; onEnabled: () => Promise<void> }) {
  const [preview, setPreview] = useState<Preview>();
  const [assignments, setAssignments] = useState<Record<string, number | null>>({});
  const [selection, setSelection] = useState<string[]>([]);
  const [target, setTarget] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [error, setError] = useState<string>();
  const [checked, setChecked] = useState(false);
  const keys = useRef(new StableOperationKeyStore());
  const pending = useRef<{ body: Record<string, unknown>; key: string } | undefined>(undefined);
  const leave = useProductionLeave(Object.keys(assignments).length > 0, busy, unknown);
  const rows = useMemo(() => preview?.items.filter(item => `${item.style_code} ${item.internal_display_sku ?? ""} ${item.standard_color} ${item.standard_size}`.toLowerCase().includes(query.toLowerCase())) ?? [], [preview, query]);
  const visible = rows.slice((page - 1) * 50, page * 50);
  const body = { assignments: Object.entries(assignments).map(([sku, store]) => ({ sku_id: Number(sku), store_id: store })) };

  async function review() {
    setBusy(true); setError(undefined); setChecked(false);
    try { setPreview(await writeApi<Preview>("/api/admin/store-setup/preview", { body, idempotent: false })); setChecked(true); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }
  async function activate() {
    if (!preview || busy) return;
    setBusy(true); setError(undefined);
    const path = "/api/admin/store-setup/activate";
    const commandBody = { ...body, expected_digest: preview.digest };
    pending.current ??= { body: commandBody, key: keys.current.forCommand(path, path, commandBody) };
    let saved = false;
    try {
      await writeApi(path, { body: pending.current.body, operationKey: pending.current.key });
      saved = true;
      keys.current.complete(path, pending.current.key); pending.current = undefined;
      setUnknown(false); setAssignments({}); setConfirming(false);
      await onEnabled();
    } catch (reason) {
      const uncertain = !saved && (!(reason instanceof ApiRequestError) || reason.status >= 500);
      setUnknown(uncertain);
      if (!uncertain) { pending.current = undefined; setChecked(false); }
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setBusy(false); }
  }
  const locked = busy || unknown;
  return <><Disclosure><summary>首次启用店铺</summary>
    <StatusMessage kind="info" title="当前继续使用原业务范围">配置完成并确认启用后，才切换店铺权限。商品归属只关联SKU，不增加库存。</StatusMessage>
    {error && <StatusMessage kind="danger" title={unknown ? "先核实原操作结果" : "配置核对未完成"}>{error}</StatusMessage>}
    <Button disabled={locked} onClick={() => void review()}>核对配置与商品</Button>
    {preview && <>
      <FormField label="查找商品"><Input value={query} disabled={locked} onChange={event => { setQuery(event.target.value); setPage(1); setSelection([]); }} /></FormField>
      <FormField label="所选SKU归属"><Select value={target} disabled={locked} onChange={event => setTarget(event.target.value)}><option value="">请选择</option>{stores.filter(store => store.status === "active").map(store => <option value={store.id} key={store.id}>{store.display_name}</option>)}<option value="unassigned">无店铺货物</option></Select></FormField>
      <Button disabled={locked || !target || !selection.length} onClick={() => { setAssignments(current => ({ ...current, ...Object.fromEntries(selection.map(sku => [sku, target === "unassigned" ? null : Number(target)])) })); setSelection([]); setChecked(false); }}>设置所选 {selection.length} 个SKU</Button>
      <Table aria-label="首次启用商品归属"><thead><tr><th><Checkbox label="本页" aria-label="选择本页待归属SKU" disabled={locked} checked={visible.some(item => !item.attribution) && visible.filter(item => !item.attribution).every(item => selection.includes(String(item.sku_id)))} onChange={event => setSelection(event.target.checked ? visible.filter(item => !item.attribution).map(item => String(item.sku_id)) : [])} /></th><th>款号</th><th>SKU</th><th>归属</th></tr></thead><tbody>{visible.map(item => {
        const sku = String(item.sku_id);
        const store = Object.hasOwn(assignments, sku) ? assignments[sku] : item.after.store_id;
        const assigned = Object.hasOwn(assignments, sku) || item.after.attribution !== "PENDING";
        return <tr key={sku}><td><Checkbox label={<span className={css.srOnly}>{`选择 ${item.internal_display_sku ?? sku}`}</span>} aria-label={`选择 ${item.internal_display_sku ?? sku}`} disabled={locked || !!item.attribution} checked={selection.includes(sku)} onChange={event => setSelection(current => event.target.checked ? [...current, sku] : current.filter(value => value !== sku))} /></td><td>{item.style_code}</td><td>{item.internal_display_sku ?? `${item.standard_color} · ${item.standard_size}`}</td><td>{assigned ? store === null ? "无店铺货物" : stores.find(value => value.id === store)?.display_name : "归属待核"}</td></tr>;
      })}</tbody></Table>
      <Pagination page={page} totalItems={rows.length} totalPages={Math.max(1, Math.ceil(rows.length / 50))} onPageChange={value => { setPage(value); setSelection([]); }} />
      {preview.blockers.length > 0 && <StatusMessage kind="warning" title="启用前还需处理"><ul>{preview.blockers.map(message => <li key={message}>{message}</li>)}</ul></StatusMessage>}
      <Button disabled={locked || !checked || preview.blockers.length > 0} onClick={() => setConfirming(true)}>确认启用范围</Button>
    </>}
  </Disclosure>
    <FormDialog open={confirming} onOpenChange={setConfirming} dismissDisabled={locked} title="启用店铺范围" actions={<><Button disabled={locked} onClick={() => setConfirming(false)}>继续核对</Button><Button disabled={busy} onClick={() => void activate()}>{unknown ? "核实原操作" : "启用店铺"}</Button></>}>
      <p>涉及 {preview?.account_count} 个现有业务账号、{preview?.items.length} 个SKU。原业务默认进入{stores.find(store => store.id === preview?.default_store_id)?.display_name}。库存数量、原订单和收发历史保持。</p>
      {error && <StatusMessage kind="danger" title="启用未完成">{error}</StatusMessage>}
    </FormDialog>{leave.prompt}</>;
}
