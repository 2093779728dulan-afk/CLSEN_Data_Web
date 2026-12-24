import type { AccessResponse, ActivityEntry, GrantResponse } from "../../api/generated";

export const grantLabels: Record<GrantResponse["state"], string> = {
  pending: "待生成凭证", active: "凭证可用", revoked: "已撤销", expired: "已到期",
  account_disabled: "账号已停用", account_changed: "账号权限已变化",
};
export const toolLabels: Record<string, string> = {
  read_sales_return_comments: "买家退货备注",
  get_sales_field_directory: "字段定义", list_sales_products: "查找款式",
  get_sales_analysis: "款式与规格分析", read_sales_source_fields: "日报源字段",
  get_sales_availability: "实际供数范围", get_sales_report: "周期报告与质量明细",
  get_sales_report_brief: "精简经营报告", get_sales_identity_links: "知识库身份对应",
};
export const callErrorLabels: Record<string, string> = {
  unauthenticated: "凭证无效或已到期", forbidden: "无权读取此范围", scope_mismatch: "站点范围不符",
  selection_not_allowed: "超出连接允许范围", analytics_revision_conflict: "来源已更新，请重新查询",
  analytics_response_too_large: "结果过大，请缩小范围", response_too_large: "结果过大，请缩小范围",
  upstream_timeout: "读取超时", upstream_unavailable: "数据服务暂不可用",
  upstream_invalid_response: "数据响应未通过核对", invalid_request: "查询参数不符合要求",
  not_found: "查询对象不存在或不可读",
};

export function latestGrants(grants: GrantResponse[]) {
  const byUser = new Map<string, GrantResponse>();
  for (const grant of [...grants].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    const key = `${grant.user_id}:${grant.store_id ?? "legacy"}`;
    if (!byUser.has(key)) byUser.set(key, grant);
  }
  return [...byUser.values()];
}
export function recentCall(items: ActivityEntry[], userId: number, grantId?: string) {
  return [...items].filter(item => item.user_id === userId && (grantId === undefined || item.grant_id === grantId))
    .sort((a, b) => Date.parse(b.queried_at) - Date.parse(a.queried_at))[0];
}
export function callState(info: AccessResponse, userId: number, grantId?: string) {
  const activity = info.activity ?? { state: "not_configured" as const, items: [] };
  if (activity.state === "unavailable") return { label: "调用记录不可读", tone: "warn" as const };
  if (activity.state === "not_configured") return { label: "调用记录待配置", tone: "quiet" as const };
  const last = grantId === undefined ? undefined : recentCall(activity.items, userId, grantId);
  if (!last) return { label: "尚未见到当前凭证调用", tone: "quiet" as const };
  return last.error_code ? { label: "最近调用未成功", tone: "warn" as const } : { label: "已记录成功调用", tone: "good" as const };
}
export function selectionSummary(selection: ActivityEntry["selection"]) {
  const text = (key: string) => typeof selection[key] === "string" ? selection[key] : undefined;
  const parts: string[] = [];
  if (text("store_id")) parts.push(`店铺 ${text("store_id")}`);
  const from = text("from_date"), to = text("to_date");
  if (from || to) parts.push([from, to].filter(Boolean).join(" ～ "));
  else if (text("anchor_date")) parts.push(text("anchor_date")!);
  const cycle = text("cycle");
  if (cycle) parts.push(({ week: "周报", month: "月报", quarter: "季报", year: "年报", custom: "自选期间" } as Record<string, string>)[cycle] ?? "周期报告");
  for (const [many, one, unit] of [["style_ids", "style_id", "款"], ["sku_ids", "sku_id", "个 SKU"]]) {
    const ids = selection[many!]; const count = Array.isArray(ids) ? ids.length : text(one!) ? 1 : 0;
    if (count) parts.push(`${count} ${unit}`);
  }
  const basis = text("return_basis");
  if (basis) parts.push(basis === "report_date" ? "报表日期" : "退货事件日期");
  if (text("view") === "quality") parts.push("质量明细");
  if (text("as_of")) parts.push(`截至 ${text("as_of")}`);
  return parts.join(" · ") || "按工具指定条件读取";
}
