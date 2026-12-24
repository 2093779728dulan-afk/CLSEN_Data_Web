import { SalesIconButton } from "./SalesIconAction";
import { ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { requestApi, writeApi } from "../../api/client";
import type { components } from "../../api/generated";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { workspaceStoreSearch } from "../../api/businessStore";
import { Button, Checkbox, FormField, Input, Select, StatusMessage, Table } from "../../design-system";
import { SalesCenterHeader } from "./SalesCenterHeader";
import { loadStyleLedger } from "./productAnalyticsApi";
import type { StyleLedgerResponse } from "./productAnalyticsTypes";
import css from "./SalesReports.module.css";

type Links = components["schemas"]["LinkResponse"];
type Item = Links["items"][number];
const states: Record<Item["state"], string> = { unconfirmed: "尚未确认", confirmed: "已留存确认依据", revoked: "已撤销对应", sales_identity_changed: "销售身份已变，请重核", knowledge_base_mismatch: "知识库范围不符", knowledge_revision_changed: "知识库版本已变，请重核" };

export function SalesIdentityPage({ today }: { today: string }) {
  const { generation } = useAuthzGeneration();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const styleId = params.get("style_id");
  const [styles, setStyles] = useState<{ generation: number; value: StyleLedgerResponse }>();
  const [stylesPage, setStylesPage] = useState(1);
  const [loaded, setLoaded] = useState<{ key: string; value: Links }>();
  const [error, setError] = useState<{ key: string; message: string }>();
  const [notice, setNotice] = useState<{ key: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const key = `${generation}:${params}:${retry}`;
  const currentKey = useRef(key); currentKey.current = key;
  useEffect(() => setBusy(false), [generation]);
  const [editing, setEditing] = useState<{ key: string; item: Item }>();
  const item = editing?.key === key ? editing.item : undefined;
  useEffect(() => {
    const controller = new AbortController();
    void loadStyleLedger({ from: today, to: today, page: stylesPage, page_size: 50, sort: "style_code", direction: "asc", fact_basis: "current", return_basis: "report_date" }, controller.signal)
      .then(value => { if (!controller.signal.aborted) setStyles({ generation, value }); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError({ key: currentKey.current, message: reason instanceof Error ? reason.message : "款式目录读取失败" }); });
    return () => controller.abort();
  }, [generation, stylesPage, today]);
  useEffect(() => {
    if (!styleId) return;
    const controller = new AbortController();
    void requestApi<Links>(`/api/dashboard/sales-identity-links?${params}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setLoaded({ key, value }); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError({ key, message: reason instanceof Error ? reason.message : "身份核对读取失败" }); });
    return () => controller.abort();
  }, [styleId, params, key]);
  const value = loaded?.key === key ? loaded.value : undefined;
  async function save(form: HTMLFormElement) {
    if (!value || !item || busy) return;
    const actor = key;
    const body = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      await writeApi("/api/dashboard/sales-identity-links", { method: "POST", idempotent: false, body: { ...body,
        sku_id: item.sku_id, expected_revision: item.revision, expected_catalog_version_id: value.catalog_version_id,
        independently_verified: body.independently_verified === "on" } });
      if (currentKey.current === actor) { setEditing(undefined); setRetry(n => n + 1); setNotice({ key: actor, message: "身份依据已保存，请读取当前版本核对。" }); }
    } catch (reason) { if (currentKey.current === actor) { setEditing(undefined); setError({ key: actor, message: `${reason instanceof Error ? reason.message : "保存未完成"} 请刷新核对实际结果后再操作。` }); } }
    finally { if (currentKey.current === actor) setBusy(false); }
  }
  return <main id="main-content" className={css.page}>
    <SalesCenterHeader title="知识库身份核对" />
    <p className={css.muted}>保留销售稳定身份与知识库 canonical 身份的明确对应依据，不按相似名称或拆码自动关联。</p>
    <form className={css.row} onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); const next = new URLSearchParams(); for (const [k, v] of form) if (v) next.set(k, typeof v === "string" ? v : ""); setParams(workspaceStoreSearch(next), { state: location.state as unknown }); }}>
      <FormField label="核对款式"><Select name="style_id" defaultValue={styleId ?? ""} key={styleId} required><option value="">选择款式</option>{styles?.generation === generation && styles.value.rows.map(row => <option value={row.style_id} key={row.style_id}>{row.style_code} · {row.standard_name}</option>)}{styleId && !styles?.value.rows.some(row => row.style_id === styleId) && <option value={styleId}>当前选择的款式</option>}</Select></FormField>
      <FormField label="知识库范围（可选）"><Input name="knowledge_base_id" maxLength={128} defaultValue={params.get("knowledge_base_id") ?? ""} /></FormField>
      <FormField label="刚查询到的知识库版本（可选）"><Input name="current_knowledge_revision" maxLength={128} defaultValue={params.get("current_knowledge_revision") ?? ""} /></FormField>
      <SalesIconButton label="核对对应" icon={<Search />} type="submit" disabled={busy} /><SalesIconButton label="刷新核对状态" icon={<RefreshCw />} disabled={busy} onClick={() => { setEditing(undefined); const p = new URLSearchParams(params); p.delete("page"); p.delete("expected_snapshot"); setParams(p, { state: location.state as unknown }); setRetry(n => n + 1); }} />
    </form>
    <div className={css.row}><SalesIconButton label="上一组款式" icon={<ChevronLeft />} disabled={stylesPage === 1 || busy} onClick={() => setStylesPage(n => n - 1)} /><span>款式目录第{stylesPage}页</span><SalesIconButton label="下一组款式" icon={<ChevronRight />} disabled={!styles || styles.value.page * styles.value.page_size >= styles.value.total_rows || busy} onClick={() => setStylesPage(n => n + 1)} /></div>
    <StatusMessage kind="info" title="两个来源分别核对">此处保存的是人工确认时的版本与依据，不代表已实时读取知识库。外部 Agent 应再查询知识库的明确身份和当前版本；不一致就分别报告销售与产品信息。知识库缺项不删除销售 SKU，也不表示销量为零。</StatusMessage>
    {error?.key === key && <StatusMessage kind="danger" title="身份核对未完成">{error.message}</StatusMessage>}
    {notice?.key === key && <p role="status">{notice.message}</p>}
    {styleId && !value && error?.key !== key && <p role="status">正在读取身份依据…</p>}
    {value && <><p>站点 {value.site_id} · 来源范围 {value.report_source_scope_id} · 目录 {value.catalog_version_id} · 共 {value.total_items} 个销售 SKU</p><div className={css.scroll}><Table aria-label="跨系统SKU身份"><thead><tr><th>销售颜色 / 尺码</th><th>销售编码</th><th>核对状态</th><th>知识库身份 / 版本</th><th>确认依据</th>{value.can_confirm && <th>操作</th>}</tr></thead><tbody>{value.items.map(row => <tr key={row.sku_id}><th>{row.standard_color} · {row.standard_size}</th><td>{row.internal_display_sku ?? "编码待核"}</td><td>{states[row.state]}</td><td>{row.confirmation ? `${row.confirmation.knowledge_base_id} / ${row.confirmation.parent_sku} / ${row.confirmation.seller_sku} / ${row.confirmation.knowledge_revision}` : "尚无对应"}</td><td>{row.confirmation?.evidence ?? "待独立核对"}</td>{value.can_confirm && <td><Button disabled={busy} onClick={() => setEditing({ key, item: row })}>核对 {row.standard_color} {row.standard_size}</Button></td>}</tr>)}</tbody></Table></div>
      <div className={css.row}><span>第{value.page}页</span>{value.page > 1 && <SalesIconButton label="上一页身份" icon={<ChevronLeft />} onClick={() => { const p = new URLSearchParams(params); p.set("page", String(value.page - 1)); p.set("expected_snapshot", value.snapshot); setParams(p, { state: location.state as unknown }); }} />}{value.has_more && <SalesIconButton label="下一页身份" icon={<ChevronRight />} onClick={() => { const p = new URLSearchParams(params); p.set("page", String(value.next_page)); p.set("expected_snapshot", value.snapshot); setParams(p, { state: location.state as unknown }); }} />}</div>
    </>}
    {value?.can_confirm && item && <form className={css.card} aria-label="确认身份依据" key={`${item.sku_id}:${key}`} onSubmit={event => { event.preventDefault(); void save(event.currentTarget); }}>
      <h2>核对 {item.standard_color} · {item.standard_size}</h2><div className={css.row}>{([ ["knowledge_base_id", "知识库范围"], ["parent_sku", "知识库款式 parent_sku"], ["seller_sku", "知识库 SKU seller_sku"], ["knowledge_revision", "实际查询的知识库版本"], ["knowledge_color", "知识库颜色"], ["knowledge_size", "知识库尺码"] ] as const).map(([name, label]) => <FormField label={label} key={name}><Input name={name} required maxLength={128} defaultValue={item.confirmation?.[name] ?? ""} /></FormField>)}</div>
      <FormField label="知识库实际查询时间（带时区）"><Input name="observed_at" required defaultValue={new Date().toISOString()} placeholder="2026-12-03T08:00:00Z" /></FormField>
      <FormField label="确认依据或撤销原因"><Input name="evidence" required maxLength={1000} placeholder="记录两边明确身份的对应证据；颜色或尺码叫法不同需说明" /></FormField>
      <FormField label="处理"><Select name="state" defaultValue="confirmed"><option value="confirmed">保存明确对应</option><option value="revoked">撤销对应（保留历史）</option></Select></FormField>
      <Checkbox name="independently_verified" required label="我已独立核对两个系统的明确身份、范围和版本，并确认本次处理" />
      <div className={css.row}><Button variant="primary" disabled={busy} type="submit">保存核对依据</Button><Button disabled={busy} onClick={() => setEditing(undefined)}>取消</Button></div>
    </form>}
  </main>;
}
