import { expect, test } from "@playwright/test";
import type { GrantResponse } from "../../src/api/generated";

test("logged-in viewer creates, activates, rotates and revokes a personal MCP connection", async ({ page }) => {
  let grant: GrantResponse | undefined;
  let issued = 0;
  await page.context().addCookies([{ name: "clsen_csrf", value: "synthetic-csrf", domain: "127.0.0.1", path: "/" }]);
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname === "/api/stores") return route.fulfill({ json: { configured: false, items: [] } });
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { id: 7, username: "mcp-test-viewer", display_name: "合成查看员", roles: ["viewer"] } });
    if (url.pathname === "/api/data-calendar/site-context") return route.fulfill({ json: { site_id: 1, site_code: "US", display_name: "合成美国站", site_config_version_id: 1, reporting_timezone: "UTC", source_timezone: "UTC", currency_code: "USD" } });
    if (url.pathname === "/api/analytics-access") return route.fulfill({ json: { public_url: "http://127.0.0.1:24390/mcp", site_id: 1, site_code: "US", read_only: true, service_name: "clsen-sales-analytics", can_manage_members: false, grants: grant ? [grant] : [] } });
    if (url.pathname.startsWith("/api/analytics-access/grants")) {
      expect(request.headers()["x-csrf-token"]).toBe("synthetic-csrf");
      if (url.pathname.endsWith("/grants")) {
        grant = { grant_id: "1".repeat(32), site_id: 1, user_id: 7, created_by: 7, username: "mcp-test-viewer", display_name: "合成查看员", state: "pending", expires_at: "2026-12-09T00:00:00Z", version: 1, created_at: "2026-12-02T00:00:00Z", activated_at: null, revoked_at: null, replaces_grant_id: null };
        return route.fulfill({ status: 201, json: grant });
      }
      expect(grant).toBeDefined();
      const body = request.postDataJSON() as { expected_version: number };
      expect(body.expected_version).toBe(grant!.version);
      const revoke = url.pathname.endsWith("/revoke");
      const previous = grant!.grant_id;
      grant = { ...grant!, version: grant!.version + 1, state: revoke ? "revoked" : "active", activated_at: "2026-12-02T00:00:00Z", revoked_at: revoke ? "2026-12-02T01:00:00Z" : null };
      if (url.pathname.endsWith("/rotate")) grant = { ...grant, grant_id: "2".repeat(32), replaces_grant_id: previous, version: 1 };
      return route.fulfill({ json: { grant, access_token: revoke ? null : `SYNTHETIC_TOKEN_${++issued}` } });
    }
    return route.fulfill({ json: {} });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ai-access");
  await expect(page.getByRole("heading", { name: "AI 接入（MCP）" })).toBeVisible();
  await expect(page.getByText("查看本站点所有成员接入")).toHaveCount(0);
  await page.getByRole("button", { name: "创建个人接入" }).click();
  await page.getByRole("button", { name: "生成个人凭证" }).click();
  const credential = page.getByLabel("个人只读凭证", { exact: true });
  await expect(credential).toHaveAttribute("type", "password");
  await expect(credential).toHaveValue("SYNTHETIC_TOKEN_1");
  await page.getByRole("button", { name: "重新生成凭证", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "确认重新生成", exact: true }).click();
  await expect(credential).toHaveValue("SYNTHETIC_TOKEN_2");
  await page.getByRole("button", { name: "刷新状态" }).click();
  await expect(credential).toHaveCount(0);
  await page.getByRole("button", { name: "撤销个人接入", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "确认撤销", exact: true }).click();
  await expect(page.getByRole("button", { name: "重新创建个人接入" })).toBeVisible();
  await expect(credential).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
