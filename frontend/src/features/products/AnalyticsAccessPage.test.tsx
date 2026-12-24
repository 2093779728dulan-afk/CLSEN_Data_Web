import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessResponse, ActivityEntry, GrantResponse } from "../../api/generated";
import type { Principal } from "../../api/types";
import { ApiRequestError } from "../../api/client";
const api = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), clipboard: vi.fn(), generation: 1 }));
vi.mock("../../api/client", async original => ({ ...await original<object>(), requestApi: api.read, writeApi: api.write }));
vi.mock("../../app/AuthzGenerationContext", () => ({ useAuthzGeneration: () => ({ generation: api.generation }) }));
import { AnalyticsAccessPage } from "./AnalyticsAccessPage";

const principal: Principal = { id: 1, username: "employee", display_name: "小林", roles: ["viewer"] };
const grant = (change: Partial<GrantResponse> = {}): GrantResponse => ({ grant_id: "a".repeat(32), user_id: 1, site_id: 1, username: "employee", display_name: "小林", created_by: 1, state: "active", version: 2, created_at: "2026-12-01T01:00:00Z", expires_at: "2026-12-14T01:00:00Z", activated_at: "2026-12-01T01:01:00Z", revoked_at: null, replaces_grant_id: null, ...change });
const call = (change: Partial<ActivityEntry> = {}): ActivityEntry => ({ id: 1, site_id: 1, user_id: 1, grant_id: "a".repeat(32), queried_at: "2026-12-07T01:00:00Z", tool: "get_sales_report_brief", elapsed_ms: 73, error_code: null, snapshot: "b".repeat(64), selection: { cycle: "month", anchor_date: "2026-11-30", style_ids: ["23"], return_basis: "report_date" }, ...change });
const info = (change: Partial<AccessResponse> = {}): AccessResponse => ({ public_url: "https://sales.example.invalid/mcp", service_name: "clsen-sales-analytics", site_id: 1, site_code: "Amazon US", read_only: true, can_manage_members: false, grants: [grant()], activity: { state: "available", items: [] }, ...change });
function show(person = principal) { return render(<MemoryRouter><AnalyticsAccessPage principal={person} /></MemoryRouter>); }
beforeEach(() => { api.generation = 1; api.read.mockReset().mockResolvedValue(info()); api.write.mockReset(); api.clipboard.mockReset().mockResolvedValue(undefined); Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: api.clipboard } }); });

describe("personal MCP onboarding and member management", () => {
  it("keeps unconfigured address, credential and actual calls distinct without issuing a grant", async () => {
    api.read.mockResolvedValue(info({ public_url: null, grants: [], activity: { state: "not_configured", items: [] } }));
    show();
    expect(await screen.findByRole("button", { name: "创建个人接入" })).toBeDisabled();
    expect(screen.getByRole("region", { name: "接入状态概览" })).toHaveTextContent("尚未创建");
    expect(screen.getByRole("region", { name: "接入状态概览" })).toHaveTextContent("调用记录待配置");
    fireEvent.click(screen.getByRole("button", { name: /2\s*配置 WorkBuddy/ }));
    expect(screen.getByText("服务地址配置后，这里会提供可复制的连接模板。")).toBeVisible();
    expect(api.read).toHaveBeenCalledTimes(1); expect(api.write).not.toHaveBeenCalled();
    expect(screen.queryByRole("checkbox", { name: "查看本站点成员接入" })).not.toBeInTheDocument();
  });
  it("generates once, masks the token, copies it only on request and clears it explicitly", async () => {
    api.read.mockResolvedValue(info({ grants: [grant({ state: "pending", version: 1 })] }));
    api.write.mockResolvedValue({ grant: grant(), access_token: "synthetic-private-token" });
    show(); fireEvent.click(await screen.findByRole("button", { name: "生成个人凭证" }));
    const input = await screen.findByLabelText("个人只读凭证"); expect(input).toHaveAttribute("type", "password");
    expect(input).toHaveValue("synthetic-private-token"); expect(api.clipboard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /2\s*配置 WorkBuddy/ }));
    expect(screen.getByLabelText("WorkBuddy 配置模板")).toHaveTextContent("YOUR_READ_ONLY_TOKEN");
    expect(screen.getByLabelText("WorkBuddy 配置模板")).not.toHaveTextContent("synthetic-private-token");
    fireEvent.click(screen.getByRole("button", { name: "复制含凭证配置" }));
    await waitFor(() => expect(api.clipboard).toHaveBeenCalledWith(expect.stringContaining("Bearer synthetic-private-token")));
    fireEvent.click(screen.getByRole("button", { name: "隐藏并清除" }));
    expect(screen.getByRole("button", { name: "复制配置模板" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /1\s*获取接入信息/ }));
    expect(screen.queryByLabelText("个人只读凭证")).not.toBeInTheDocument();
    expect(api.write).toHaveBeenCalledTimes(1);
  });
  it("requires rotation confirmation and does not attribute old grant calls to the new credential", async () => {
    api.read.mockResolvedValue(info({ activity: { state: "available", items: [call()] } }));
    const replacement = grant({ grant_id: "c".repeat(32), version: 1, replaces_grant_id: "a".repeat(32), created_at: "2026-12-07T02:00:00Z" });
    api.write.mockResolvedValue({ grant: replacement, access_token: "synthetic-new-token" });
    show(); fireEvent.click(await screen.findByRole("button", { name: "重新生成凭证" }));
    let dialog = screen.getByRole("dialog", { name: "重新生成个人凭证" });
    fireEvent.click(within(dialog).getByRole("button", { name: "取消" })); expect(api.write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "重新生成凭证" }));
    dialog = screen.getByRole("dialog", { name: "重新生成个人凭证" });
    fireEvent.click(within(dialog).getByRole("button", { name: "确认重新生成" }));
    await screen.findByLabelText("个人只读凭证");
    expect(api.write).toHaveBeenCalledWith(`/api/analytics-access/grants/${"a".repeat(32)}/rotate`, { method: "POST", idempotent: false, body: { expected_version: 2 } });
    expect(screen.getByRole("region", { name: "接入状态概览" })).toHaveTextContent("尚未见到当前凭证调用");
  });
  it.each([409, 503])("locks uncertain mutation results until an explicit read after %s", async status => {
    api.read.mockResolvedValue(info({ grants: [grant({ state: "pending" })] }));
    api.write.mockRejectedValue(new ApiRequestError(status, "mcp_grant_revision_conflict", "unavailable"));
    show(); fireEvent.click(await screen.findByRole("button", { name: "生成个人凭证" }));
    await screen.findByText(/请先刷新状态核对结果/);
    expect(screen.getByRole("button", { name: "生成个人凭证" })).toBeDisabled();
    expect(api.write).toHaveBeenCalledTimes(1);
    api.read.mockResolvedValue(info({ grants: [grant({ state: "pending", version: 3 })] }));
    fireEvent.click(screen.getByRole("button", { name: "刷新状态" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "生成个人凭证" })).toBeEnabled());
    expect(api.write).toHaveBeenCalledTimes(1);
  });
  it("recovers from a denied copy without leaving the old copy error visible", async () => {
    api.clipboard.mockRejectedValueOnce(new Error("denied")); show();
    await screen.findByRole("button", { name: "重新生成凭证" });
    fireEvent.click(screen.getByRole("button", { name: /2\s*配置 WorkBuddy/ }));
    fireEvent.click(screen.getByRole("button", { name: "复制配置模板" }));
    await screen.findByText("复制失败，请手动选择内容复制。");
    fireEvent.click(screen.getByRole("button", { name: "复制配置模板" }));
    await screen.findByText("配置模板已复制。");
    expect(screen.queryByText("复制失败，请手动选择内容复制。")).not.toBeInTheDocument();
  });
  it("keeps failed rotation locked inside the dialog until refreshing the current version", async () => {
    api.write.mockRejectedValue(new ApiRequestError(409, "mcp_grant_revision_conflict", "stale")); show();
    fireEvent.click(await screen.findByRole("button", { name: "重新生成凭证" }));
    const dialog = screen.getByRole("dialog", { name: "重新生成个人凭证" });
    fireEvent.click(within(dialog).getByRole("button", { name: "确认重新生成" }));
    await within(dialog).findByText("操作结果待核对");
    expect(within(dialog).queryByRole("button", { name: "确认重新生成" })).not.toBeInTheDocument();
    api.read.mockResolvedValue(info({ grants: [grant({ version: 5 })] }));
    fireEvent.click(within(dialog).getByRole("button", { name: "刷新状态后核对" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "重新生成凭证" })).toBeEnabled());
    expect(api.write).toHaveBeenCalledTimes(1);
  });
  it("drops an in-flight secret when the authenticated account changes", async () => {
    let finish!: (value: unknown) => void;
    api.read.mockResolvedValue(info({ grants: [grant({ state: "pending" })] }));
    api.write.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const view = show(); fireEvent.click(await screen.findByRole("button", { name: "生成个人凭证" }));
    api.read.mockResolvedValue(info({ grants: [] })); api.generation++;
    view.rerender(<MemoryRouter><AnalyticsAccessPage principal={{ ...principal, id: 2, display_name: "其他员工" }} /></MemoryRouter>);
    await screen.findByRole("button", { name: "创建个人接入" });
    await act(async () => { finish({ grant: grant(), access_token: "old-account-secret" }); await Promise.resolve(); });
    expect(screen.queryByLabelText("个人只读凭证")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "接入状态概览" })).toHaveTextContent("尚未创建");
  });
  it("shows authorization changes and lets the owner re-create through the original endpoint", async () => {
    api.read.mockResolvedValue(info({ grants: [grant({ state: "account_changed" })] })); show();
    expect(await screen.findByRole("button", { name: "重新创建个人接入" })).toBeEnabled();
    expect(screen.getByRole("region", { name: "接入状态概览" })).toHaveTextContent("账号权限已变化");
    expect(screen.queryByRole("button", { name: "重新生成凭证" })).not.toBeInTheDocument();
  });
  it("keeps unavailable records distinct from no calls and translates tool selection without guessing style codes", async () => {
    api.read.mockResolvedValue(info({ activity: { state: "unavailable", items: [] } })); show();
    expect(await screen.findByText("调用记录暂不可读")).toBeVisible();
    expect(screen.getByRole("region", { name: "接入状态概览" })).toHaveTextContent("调用记录不可读");
    api.read.mockResolvedValue(info({ activity: { state: "available", items: [call({ error_code: "analytics_revision_conflict" })] } }));
    fireEvent.click(screen.getByRole("button", { name: "刷新状态" }));
    const table = await screen.findByRole("table", { name: "MCP 调用记录" });
    expect(table).toHaveTextContent("精简经营报告"); expect(table).toHaveTextContent("1 款");
    expect(table).toHaveTextContent("来源已更新，请重新查询"); expect(table).not.toHaveTextContent("款号 23");
    expect(within(table).getByText("技术详情").closest("details")).not.toHaveAttribute("open");
  });
  it("filters current member grants, edits expiry, and keeps other members' calls separate from personal status", async () => {
    const other = grant({ user_id: 2, grant_id: "d".repeat(32), username: "other", display_name: "小蔡", version: 4 });
    const data = info({ can_manage_members: true, grants: [other, grant(), grant({ ...other, grant_id: "e".repeat(32), state: "revoked", created_at: "2026-11-01T00:00:00Z" })], activity: { state: "available", items: [call({ user_id: 2, grant_id: other.grant_id })] } });
    api.read.mockResolvedValue(data); api.write.mockResolvedValue({ ...other, version: 5 }); show({ ...principal, roles: ["admin"] });
    fireEvent.click(await screen.findByRole("checkbox", { name: "查看本站点成员接入" }));
    await waitFor(() => expect(api.read).toHaveBeenLastCalledWith("/api/analytics-access?all_members=true", expect.any(Object)));
    const table = await screen.findByRole("table", { name: "成员接入列表" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByRole("region", { name: "接入状态概览" })).toHaveTextContent("尚未见到当前凭证调用");
    fireEvent.change(screen.getByLabelText("搜索成员"), { target: { value: "other" } });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    fireEvent.click(within(table).getByRole("button", { name: "修改有效期" }));
    const dialog = screen.getByRole("dialog", { name: "修改接入有效期" });
    fireEvent.change(within(dialog).getByLabelText("新的有效期"), { target: { value: "90" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存有效期" }));
    await waitFor(() => expect(api.write).toHaveBeenCalledWith(`/api/analytics-access/grants/${other.grant_id}/expiry`, { method: "PATCH", idempotent: false, body: { expected_version: 4, days: 90 } }));
    expect(screen.queryByLabelText("个人只读凭证")).not.toBeInTheDocument();
  });
});


describe("fixed multi-store MCP connections", () => {
  const stores = [{ store_id: 10, display_name: "广州", report_source_scope_id: 1 }, { store_id: 20, display_name: "武汉", report_source_scope_id: 2 }, { store_id: 30, display_name: "新店", report_source_scope_id: null }];
  it("requires explicit stores and default without revoking the old credential", async () => {
    api.read.mockResolvedValue(info({ available_stores: stores, grants: [grant({ store_id: 10, allowed_store_ids: [10] })] }));
    api.write.mockResolvedValue(grant({ grant_id: "f".repeat(32), state: "pending", store_id: 20, allowed_store_ids: [10, 20] }));
    show();
    fireEvent.change(await screen.findByLabelText("个人接入选择"), { target: { value: "" } });
    const create = screen.getByRole("button", { name: "创建个人接入" });
    expect(create).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "新店（报表来源未就绪）" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "广州" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "武汉" }));
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByLabelText("默认查询店铺"), { target: { value: "20" } });
    fireEvent.click(create);
    await waitFor(() => expect(api.write).toHaveBeenCalledWith("/api/analytics-access/grants", { method: "POST", idempotent: false, body: { days: 7, store_id: 20, store_ids: [10, 20] } }));
    expect(api.write).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "生成个人凭证" })).toBeVisible();
    expect(within(screen.getByLabelText("个人接入选择")).getAllByRole("option")).toHaveLength(3);
  });
  it("keeps two active credentials visible and rotates only the selected fixed scope", async () => {
    const second = grant({ grant_id: "b".repeat(32), store_id: 20, allowed_store_ids: [10, 20] });
    api.read.mockResolvedValue(info({ available_stores: stores, grants: [grant({ store_id: 10, allowed_store_ids: [10] }), second] }));
    api.write.mockResolvedValue({ grant: second, access_token: "synthetic-token" });
    show();
    fireEvent.change(await screen.findByLabelText("个人接入选择"), { target: { value: second.grant_id } });
    expect(screen.getByText(/固定授权：广州（ID 10）、武汉（ID 20）/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "重新生成凭证" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "确认重新生成" }));
    await waitFor(() => expect(api.write).toHaveBeenCalledWith(`/api/analytics-access/grants/${second.grant_id}/rotate`, { method: "POST", idempotent: false, body: { expected_version: 2 } }));
  });
});
