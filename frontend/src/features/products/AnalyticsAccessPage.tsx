import { RefreshCw, ArrowRight, ShieldCheck, Link2, KeyRound, Activity } from "lucide-react";
import { useLocation } from "react-router-dom";
import { salesNavigation } from "./salesNavigation";
import { useEffect, useRef, useState } from "react";
import { ApiRequestError, requestApi, writeApi } from "../../api/client";
import type { AccessResponse, GrantResponse, SecretGrantResponse } from "../../api/generated";
import type { Principal } from "../../api/types";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { Button, Checkbox, Dialog, Disclosure, FormField, Input, LinkButton, Select, StatusBadge, StatusMessage, Table } from "../../design-system";
import { SalesIconButton } from "./SalesIconAction";
import { SalesCenterHeader } from "./SalesCenterHeader";
import { callErrorLabels, callState, grantLabels, latestGrants, recentCall, selectionSummary, toolLabels } from "./analyticsAccessPresentation";
import css from "./AnalyticsAccessPage.module.css";

const steps = ["获取接入信息", "配置 WorkBuddy", "确认调用", "查询验证"];
const terms = [7, 30, 90, 365];
function date(value: string) { return new Date(value).toLocaleString("zh-CN", { hour12: false }); }
function accessError(error: unknown) {
  if (error instanceof ApiRequestError) {
    if (error.status === 401 || error.status === 403) return "当前账号或权限不可用，请重新登录或联系管理员。";
    if (error.code === "mcp_endpoint_unconfigured") return "接入地址尚未配置。";
    if (error.code === "mcp_grant_exists") return "该默认店铺已有有效接入，请选择原接入管理；改变范围需明确撤销原接入，或选择其他默认店铺创建。";
    if (error.status === 409) return "接入信息已变化，请刷新状态后重试。";
  }
  return "请求未完成，请稍后重试。";
}
type Confirmation = { action: "rotate" | "revoke" | "expiry"; grant: GrantResponse };

export function AnalyticsAccessPage({ principal }: { principal: Principal }) {
  const { generation } = useAuthzGeneration();
  const navigation = salesNavigation(useLocation()).context;
  const [allMembers, setAllMembers] = useState(false);
  const [step, setStep] = useState(0);
  const [days, setDays] = useState(7);
  const [selectedGrant, setSelectedGrant] = useState<string>();
  const [storeIds, setStoreIds] = useState<number[]>([]);
  const [defaultStore, setDefaultStore] = useState("");
  const [memberDays, setMemberDays] = useState(30);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberFilter, setMemberFilter] = useState("all");
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([principal.id, generation, allMembers]);
  const currentKey = useRef(key); currentKey.current = key;
  const [loaded, setLoaded] = useState<{ key: string; info: AccessResponse }>();
  const [secret, setSecret] = useState<{ key: string; grantId: string; token: string }>();
  const [reading, setReading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: string; message: string; operation?: "copy" }>();
  const [notice, setNotice] = useState<string>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const info = loaded?.key === key ? loaded.info : undefined;
  const members = latestGrants(info?.grants ?? []);
  const ownGrants = members.filter(grant => grant.user_id === principal.id);
  const own = selectedGrant === "" ? undefined : ownGrants.find(grant => grant.grant_id === selectedGrant) ?? ownGrants[0];
  const choices = info?.available_stores ?? [];
  const storeName = (id: number) => choices.find(store => store.store_id === id)?.display_name ?? `店铺 ${id}`;
  const grantScope = (grant: GrantResponse) => (grant.allowed_store_ids ?? (grant.store_id ? [grant.store_id] : [])).map(id => `${storeName(id)}（ID ${id}）`).join("、") || "原固定来源（不会自动扩权）";
  const token = secret?.key === key && info?.grants.some(grant => grant.grant_id === secret.grantId && grant.state === "active") ? secret.token : undefined;
  useEffect(() => {
    const controller = new AbortController();
    currentKey.current = key;
    setSecret(undefined); setError(undefined); setNotice(undefined); setBusy(false); setReading(true); setConfirmation(undefined);
    setSelectedGrant(undefined); setStoreIds([]); setDefaultStore("");
    const [, , members] = JSON.parse(key) as [unknown, unknown, boolean];
    void requestApi<AccessResponse>(`/api/analytics-access?all_members=${members}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) { setLoaded({ key, info: value }); setNeedsRefresh(false); } })
      .catch((reason: unknown) => { if (!controller.signal.aborted) { setNeedsRefresh(true); setError({ key, message: accessError(reason) }); } })
      .finally(() => { if (!controller.signal.aborted) setReading(false); });
    return () => { controller.abort(); currentKey.current = ""; };
  }, [key, retry]);
  function refresh() { setSecret(undefined); setNeedsRefresh(true); setConfirmation(undefined); setRetry(value => value + 1); }
  async function mutate(path: string, body: object, method: "POST" | "PATCH" = "POST") {
    if (busy || needsRefresh || reading) return false;
    const actor = key; setBusy(true); setSecret(undefined); setNotice(undefined); setError(undefined);
    try {
      const result = await writeApi<GrantResponse | SecretGrantResponse>(path, { body, method, idempotent: false });
      if (currentKey.current !== actor) return false;
      const grant = "grant" in result ? result.grant : result;
      setLoaded(current => current?.key === actor ? { key: actor, info: { ...current.info,
        grants: [grant, ...current.info.grants.filter(item => item.grant_id !== grant.grant_id && item.grant_id !== grant.replaces_grant_id)] } } : current);
      setSelectedGrant(grant.grant_id);
      if ("access_token" in result && result.access_token) setSecret({ key: actor, grantId: grant.grant_id, token: result.access_token });
      setNotice("access_token" in result && result.access_token ? "凭证已生成，请复制保存；离开页面或刷新后无法再次查看。" : "接入状态已更新。");
      return true;
    } catch (reason) {
      if (currentKey.current === actor) { setNeedsRefresh(true); setError({ key: actor, message: `${accessError(reason)} 请先刷新状态核对结果，再继续操作。` }); }
      return false;
    } finally { if (currentKey.current === actor) setBusy(false); }
  }
  const configuration = (credential = "YOUR_READ_ONLY_TOKEN") => JSON.stringify({ mcpServers: { "clsen-data-web": {
    url: info?.public_url, disabled: false, headers: { Authorization: `Bearer ${credential}` },
  } } }, null, 2);
  async function copy(value: string, label: string) {
    const actor = key;
    try { await navigator.clipboard.writeText(value); if (currentKey.current === actor) { setNotice(`${label}已复制。`); setError(previous => previous?.operation === "copy" ? undefined : previous); } }
    catch { if (currentKey.current === actor) setError({ key: actor, message: "复制失败，请手动选择内容复制。", operation: "copy" }); }
  }
  async function confirm() {
    if (!confirmation) return;
    const { action, grant } = confirmation;
    const body = { expected_version: grant.version, ...(action === "expiry" ? { days: memberDays } : {}) };
    if (await mutate(`/api/analytics-access/grants/${grant.grant_id}/${action}`, body, action === "expiry" ? "PATCH" : "POST")) setConfirmation(undefined);
  }
  const locked = busy || reading || needsRefresh;
  const activity = info?.activity ?? { state: "not_configured" as const, items: [] };
  const ownCall = info && callState(info, principal.id, own?.grant_id);
  const lastOwnCall = own && info ? recentCall(activity.items, principal.id, own.grant_id) : undefined;
  const editable = own && ["pending", "active", "expired"].includes(own.state);
  const canRecreate = !own || ["revoked", "account_changed"].includes(own.state);
  const validStores = !choices.length || (storeIds.length > 0 && storeIds.includes(Number(defaultStore)));
  const visibleMembers = members.filter(grant => (memberFilter === "all" || grant.state === memberFilter)
    && `${grant.display_name} ${grant.username}`.toLocaleLowerCase().includes(memberSearch.trim().toLocaleLowerCase()));
  const activities = activity.items;
  const currentError = error?.key === key ? error.message : undefined;
  return <main id="main-content" className={css.page}>
    <SalesCenterHeader title="AI 接入（MCP）" actions={<SalesIconButton label="刷新状态" icon={<RefreshCw />} onClick={refresh} disabled={busy || reading} />} />
    <p className={css.intro}>连接 WorkBuddy，读取当前账号获准范围内的销售与退货数量。</p>
    {currentError && <StatusMessage kind="danger" title="接入操作未完成">{currentError}</StatusMessage>}
    {notice && <p role="status" className={css.notice}>{notice}</p>}
    {!info ? !currentError && <p role="status">正在读取接入状态…</p> : <>
      <section className={css.statusGrid} aria-label="接入状态概览">
        <div><span><Link2 size={16} />服务地址</span><strong>{info.public_url ? "已配置" : "待配置"}</strong></div>
        <div><span><KeyRound size={16} />个人凭证</span><StatusBadge label={own ? grantLabels[own.state] : "尚未创建"} tone={own?.state === "active" ? "good" : own && !["pending", "revoked"].includes(own.state) ? "warn" : "quiet"} /></div>
        <div><span><Activity size={16} />当前凭证调用</span><StatusBadge label={ownCall!.label} tone={ownCall!.tone} /></div>
      </section>
      {!info.public_url && <StatusMessage kind="warning" title="接入地址待配置">当前环境尚未配置正式 MCP 地址，暂不能创建或生成凭证。可以先查看接入步骤和供数范围。</StatusMessage>}
      <section className={css.card} aria-label="个人 MCP 接入">
        <ol className={css.steps} aria-label="MCP 接入步骤">{steps.map((label, index) => <li key={label}><button type="button" aria-current={step === index ? "step" : undefined} onClick={() => setStep(index)}><span>{index + 1}</span>{label}</button></li>)}</ol>
        {step === 0 && <div className={css.stepBody}>
          <div className={css.sectionHeading}><h2>获取接入信息</h2><span>{principal.display_name} · {info.site_code}</span></div>
          <div className={css.scope}><ShieldCheck size={20} /><div><strong>个人只读 · 销售与退货</strong><p>凭证固定授权店铺，查询时仍核对当前账号权限；新增账号权限不会扩大旧凭证。具体来源、已发布日期和缺口可在供数范围核对；不提供金额统计或库存读取。</p></div><LinkButton variant="quiet" to="/products/availability" state={navigation}>查看供数范围</LinkButton></div>
          {choices.length > 0 && <>
            <FormField label="个人接入选择"><Select value={own?.grant_id ?? ""} disabled={locked} onChange={event => { setSelectedGrant(event.target.value); setSecret(undefined); setStoreIds([]); setDefaultStore(""); }}>
              {ownGrants.map(grant => <option key={grant.grant_id} value={grant.grant_id}>{grantScope(grant)} · {grantLabels[grant.state]}</option>)}
              <option value="">创建新的店铺接入</option>
            </Select></FormField>
            {own && <p>固定授权：{grantScope(own)}；默认：{own.store_id ? storeName(own.store_id) : "原固定来源"}。轮换保持这个范围。</p>}
            {canRecreate && <fieldset disabled={locked}><legend>明确授权店铺</legend>{choices.map(store => <Checkbox key={store.store_id} label={`${store.display_name}${store.report_source_scope_id === null ? "（报表来源未就绪）" : ""}`} disabled={store.report_source_scope_id === null} checked={storeIds.includes(store.store_id)} onChange={event => { setStoreIds(current => event.target.checked ? [...current, store.store_id] : current.filter(id => id !== store.store_id)); if (!event.target.checked && defaultStore === String(store.store_id)) setDefaultStore(""); }} />)}
              <FormField label="默认查询店铺"><Select value={defaultStore} onChange={event => setDefaultStore(event.target.value)}><option value="">请选择默认店铺</option>{choices.filter(store => storeIds.includes(store.store_id)).map(store => <option key={store.store_id} value={store.store_id}>{store.display_name}</option>)}</Select></FormField>
              <p>每次查询只选择一个已授权店铺；不会跨店合计。旧凭证继续按原固定范围生效。</p>
            </fieldset>}
          </>}
          {info.public_url && <FormField label="服务地址"><div className={css.copyRow}><Input value={info.public_url} readOnly /><Button onClick={() => void copy(info.public_url!, "服务地址")}>复制地址</Button></div></FormField>}
          <div className={css.row}>{own && <><StatusBadge label={grantLabels[own.state]} tone={own.state === "active" ? "good" : "quiet"} /><span>到期：{date(own.expires_at)}</span></>}
            {(canRecreate || editable) && <FormField label="有效期"><Select value={days} onChange={event => setDays(Number(event.target.value))}>{terms.map(term => <option key={term} value={term}>{term}天</option>)}</Select></FormField>}
            {canRecreate && <Button variant="primary" disabled={locked || !info.public_url || !validStores} onClick={() => void mutate("/api/analytics-access/grants", { days, ...(choices.length ? { store_id: Number(defaultStore), store_ids: storeIds } : {}) })}>{own ? "重新创建个人接入" : "创建个人接入"}</Button>}
            {own?.state === "pending" && <Button variant="primary" disabled={locked || !info.public_url} onClick={() => void mutate(`/api/analytics-access/grants/${own.grant_id}/activate`, { expected_version: own.version })}>生成个人凭证</Button>}
            {own?.state === "active" && <Button disabled={locked || !info.public_url} onClick={() => setConfirmation({ action: "rotate", grant: own })}>重新生成凭证</Button>}
            {editable && <Button variant="quiet" disabled={locked} onClick={() => void mutate(`/api/analytics-access/grants/${own.grant_id}/expiry`, { expected_version: own.version, days }, "PATCH")}>更新有效期</Button>}
            {own && own.state !== "revoked" && <Button variant="quiet" disabled={locked} onClick={() => setConfirmation({ action: "revoke", grant: own })}>撤销个人接入</Button>}
          </div>
          {token && <div className={css.secretPanel}><FormField label="个人只读凭证"><Input type="password" value={token} readOnly autoComplete="off" /></FormField><div className={css.row}><Button onClick={() => void copy(token, "个人凭证")}>复制凭证</Button><Button variant="quiet" onClick={() => setSecret(undefined)}>隐藏并清除</Button></div><p>完整值仅在本次页面内可用，刷新或离开页面后不保留。</p></div>}
        </div>}
        {step === 1 && <div className={css.stepBody}><h2>配置 WorkBuddy</h2><ol className={css.instructions}><li>打开 WorkBuddy 的 MCP 设置，新增 HTTP / Streamable HTTP 服务。</li><li>填写服务地址，将本人凭证放入 Authorization。</li><li>保存并连接；保留已经配置的其他服务。</li></ol>
          {info.public_url ? <><Disclosure><summary>查看配置模板</summary><pre className={css.config} aria-label="WorkBuddy 配置模板">{configuration()}</pre></Disclosure><div className={css.row}><Button variant="primary" onClick={() => void copy(configuration(token), token ? "含个人凭证的配置" : "配置模板")}>{token ? "复制含凭证配置" : "复制配置模板"}</Button>{token && <Button variant="quiet" onClick={() => setSecret(undefined)}>隐藏并清除</Button>}</div><p>{token ? "复制内容含本人的凭证，请仅保存在受保护的客户端配置。" : "模板中的 YOUR_READ_ONLY_TOKEN 需要替换为本人凭证。"}</p></> : <p>服务地址配置后，这里会提供可复制的连接模板。</p>}
        </div>}
        {step === 2 && <div className={css.stepBody}><h2>确认调用</h2><p>在 WorkBuddy 中连接 clsen-data-web（协议标识 clsen-sales-analytics），核对预期的{Object.keys(toolLabels).length}个查询工具，然后执行一次供数范围查询。</p><Disclosure><summary>预期工具与用途</summary><dl className={css.tools}>{Object.entries(toolLabels).map(([name, label]) => <div key={name}><dt>{label}</dt><dd>{name}</dd></div>)}</dl></Disclosure>
          <div className={css.row}><StatusBadge label={ownCall!.label} tone={ownCall!.tone} /><Button disabled={busy || reading} onClick={refresh}>刷新调用状态</Button>{lastOwnCall && <span>{date(lastOwnCall.queried_at)} · {toolLabels[lastOwnCall.tool] ?? "查询工具"}</span>}</div>
          <p>凭证可用不代表客户端已连通。这里只依据当前凭证的实际工具调用记录；最近50条未出现记录时，无法判定从未调用或已断开。</p>
          <Disclosure><summary>连接问题怎么处理</summary><dl className={css.tools}><div><dt>认证失败</dt><dd>核对凭证和有效期；重新生成后，需要同步更新 WorkBuddy 配置。</dd></div><div><dt>地址无法访问</dt><dd>核对正式 HTTPS 地址、网络和证书。</dd></div><div><dt>未发现工具</dt><dd>在客户端刷新工具清单或重新连接，再核对服务名称。</dd></div></dl></Disclosure>
        </div>}
        {step === 3 && <div className={css.stepBody}><h2>查询验证</h2><p>先核对实际有报日期，再指定款式、期间和退货口径。可复制下面的问题到外部 Agent。</p><div className={css.example}><p>请调用销售 MCP，查询当前账号的销售与退货日报供数范围，说明最新发布日期和缺报；再按我指定的款式与期间读取精简数量报告，保留来源版本和质量解释。</p><Button onClick={() => void copy("请调用销售 MCP，查询当前账号的销售与退货日报供数范围，说明最新发布日期和缺报；再按我指定的款式与期间读取精简数量报告，保留来源版本和质量解释。", "验证问题")}>复制验证问题</Button></div><p>页面与 MCP 使用同条件的服务端汇总。知识库身份和版本须另行核对；退货件数不代表同期订单的最终退货率。</p><LinkButton variant="quiet" to={navigation.reportUrl} state={navigation}>前往经营总览核对</LinkButton></div>}
        <div className={css.stepFooter}>{step > 0 && <Button variant="quiet" onClick={() => setStep(value => value - 1)}>上一步</Button>}{step < steps.length - 1 && <Button icon={<ArrowRight />} onClick={() => setStep(value => value + 1)}>下一步</Button>}</div>
      </section>
      <section className={css.card} aria-label="MCP 实际调用记录"><div className={css.sectionHeading}><h2>最近实际调用</h2><span>{allMembers ? "本站点成员" : "仅本人"} · 最近50条</span></div>
        {activity.state === "not_configured" ? <p>本环境尚未配置调用记录，无法据此判断客户端连接状态。</p> : activity.state === "unavailable" ? <StatusMessage kind="warning" title="调用记录暂不可读">请刷新状态后重试，不能将读取失败当作没有调用。</StatusMessage> : !activities.length ? <p>当前范围尚无可显示的实际调用记录。</p> : <div className={css.tableScroll}><Table aria-label="MCP 调用记录"><thead><tr><th>时间 / 成员</th><th>查询</th><th>结果</th><th>详情</th></tr></thead><tbody>{activities.map(entry => <tr key={entry.id}><td>{date(entry.queried_at)}<small>{members.find(member => member.user_id === entry.user_id)?.display_name ?? `账号 ${entry.user_id}`}</small></td><td><strong>{toolLabels[entry.tool] ?? "查询工具"}</strong><small>{selectionSummary(entry.selection)}</small></td><td><StatusBadge label={entry.error_code ? callErrorLabels[entry.error_code] ?? "调用未完成" : "成功"} tone={entry.error_code ? "warn" : "good"} /><small>{entry.elapsed_ms} ms</small></td><td><Disclosure><summary>技术详情</summary><pre className={css.config}>{JSON.stringify({ tool: entry.tool, selection: entry.selection, ...(entry.error_code ? { error_code: entry.error_code } : {}), snapshot: entry.snapshot }, null, 2)}</pre></Disclosure></td></tr>)}</tbody></Table></div>}
        <Disclosure><summary>记录范围</summary><p>本站点保留最近1000条业务工具记录，页面读取最近50条；不记录凭证或日报原文。传输层认证失败、工具执行前拒绝的参数请求不计入此列表。记录存在不保证此刻仍连接。</p></Disclosure>
      </section>
      {info.can_manage_members && <section className={css.card} aria-label="成员接入管理"><div className={css.sectionHeading}><h2>成员接入管理</h2><Checkbox label="查看本站点成员接入" checked={allMembers} onChange={event => setAllMembers(event.target.checked)} /></div>
        {!allMembers ? <p>选择后查看已留存接入的成员。管理员可修改有效期或撤销接入，不能获取他人的完整凭证。</p> : <><div className={css.row}><FormField label="搜索成员"><Input value={memberSearch} onChange={event => setMemberSearch(event.target.value)} placeholder="姓名或账号" /></FormField><FormField label="授权状态"><Select value={memberFilter} onChange={event => setMemberFilter(event.target.value)}><option value="all">全部状态</option>{Object.entries(grantLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}</Select></FormField><span>{members.length} 组已留存接入</span></div>
          <div className={css.tableScroll}><Table aria-label="成员接入列表"><thead><tr><th>成员</th><th>凭证状态</th><th>到期时间</th><th>最近实际调用</th><th>操作</th></tr></thead><tbody>{visibleMembers.map(grant => { const last = recentCall(activities, grant.user_id, grant.grant_id); return <tr key={grant.grant_id}><th>{grant.display_name}<small>{grant.username}</small><small>{grantScope(grant)}</small></th><td>{grantLabels[grant.state]}</td><td>{date(grant.expires_at)}</td><td>{activity.state === "unavailable" ? "记录暂不可读" : activity.state === "not_configured" ? "记录未配置" : last ? date(last.queried_at) : "未见于最近50条"}</td><td><div className={css.row}>{["pending", "active", "expired"].includes(grant.state) && <Button variant="quiet" disabled={locked} onClick={() => { setMemberDays(30); setConfirmation({ action: "expiry", grant }); }}>修改有效期</Button>}{grant.state !== "revoked" && <Button variant="quiet" disabled={locked} onClick={() => setConfirmation({ action: "revoke", grant })}>撤销 {grant.display_name} 的接入</Button>}</div></td></tr>; })}</tbody></Table></div>{!visibleMembers.length && <p>没有符合条件的成员接入。</p>}<p>本表不是员工目录；未创建过接入的员工不在列表中，仍可按原权限自行创建个人接入。</p>
        </>}
      </section>}
      <Dialog open={confirmation !== undefined} onOpenChange={open => { if (!open) setConfirmation(undefined); }} dismissDisabled={busy} title={confirmation?.action === "rotate" ? "重新生成个人凭证" : confirmation?.action === "expiry" ? "修改接入有效期" : "撤销接入"}>
        {confirmation && <div className={css.confirmation}><p>{confirmation.grant.display_name} · {confirmation.grant.username}</p>{confirmation.action === "rotate" ? <p>旧凭证将立即失效。保存新凭证后，请同步更新客户端配置。</p> : confirmation.action === "revoke" ? <p>撤销后该凭证的后续查询会被拒绝，客户端需要重新配置有效接入。</p> : <FormField label="新的有效期"><Select value={memberDays} onChange={event => setMemberDays(Number(event.target.value))}>{terms.map(term => <option key={term} value={term}>{term}天</option>)}</Select></FormField>}
          {currentError && <StatusMessage kind="danger" title="操作结果待核对">{currentError}</StatusMessage>}
          <div className={css.row}><Button variant="quiet" disabled={busy} onClick={() => setConfirmation(undefined)}>取消</Button>{needsRefresh ? <Button onClick={refresh}>刷新状态后核对</Button> : <Button variant={confirmation.action === "revoke" ? "danger" : "primary"} loading={busy} disabled={reading} onClick={() => void confirm()}>{confirmation.action === "rotate" ? "确认重新生成" : confirmation.action === "expiry" ? "保存有效期" : "确认撤销"}</Button>}</div>
        </div>}
      </Dialog>
    </>}
  </main>;
}
