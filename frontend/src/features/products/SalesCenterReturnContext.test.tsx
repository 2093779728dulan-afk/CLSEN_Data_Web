import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { SalesAvailabilityPage } from "./SalesAvailabilityPage";
import { SalesIdentityPage } from "./SalesIdentityPage";

vi.mock("../../api/client", () => ({ requestApi: () => new Promise(() => {}), writeApi: vi.fn() }));
vi.mock("./productAnalyticsApi", () => ({ loadStyleLedger: () => new Promise(() => {}) }));
vi.mock("../../app/AuthzGenerationContext", () => ({ useAuthzGeneration: () => ({ generation: 1 }) }));

function Location() {
  const location = useLocation();
  return <><output aria-label="当前查询">{location.search}</output><output aria-label="当前返回上下文">{JSON.stringify(location.state)}</output></>;
}

describe("sales center return context", () => {
  const reportUrl = "/products/reports?cycle=week&anchor_date=2026-11-28&sku_ids=1&sku_ids=2";
  const dailyUrl = "/products/daily?from=2026-11-23&to=2026-11-29&sku_ids=1&sku_ids=2";
  it("keeps report and records selections after querying availability dates", async () => {
    render(<MemoryRouter initialEntries={[{ pathname: "/products/availability", state: { reportUrl, dailyUrl } }]}><SalesAvailabilityPage today="2026-12-07" /><Location /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("开始日期"), { target: { value: "2026-11-23" } });
    fireEvent.change(screen.getByLabelText("结束日期"), { target: { value: "2026-11-29" } });
    fireEvent.click(screen.getByRole("button", { name: "查询供数范围" }));
    await waitFor(() => expect(screen.getByLabelText("当前查询")).toHaveTextContent("from=2026-11-23&to=2026-11-29"));
    expect(screen.getByRole("link", { name: "经营总览" })).toHaveAttribute("href", reportUrl);
    expect(screen.getByRole("link", { name: "数据明细" })).toHaveAttribute("href", dailyUrl);
  });
  it("keeps report and records selections after identity query and refresh", async () => {
    render(<MemoryRouter initialEntries={[{ pathname: "/products/identities", search: "?style_id=1", state: { reportUrl, dailyUrl } }]}><SalesIdentityPage today="2026-12-07" /><Location /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("知识库范围（可选）"), { target: { value: "explicit-scope" } });
    fireEvent.click(screen.getByRole("button", { name: "核对对应" }));
    await waitFor(() => expect(screen.getByLabelText("当前查询")).toHaveTextContent("knowledge_base_id=explicit-scope"));
    expect(screen.getByLabelText("当前返回上下文")).toHaveTextContent(JSON.stringify({ reportUrl, dailyUrl }));
    fireEvent.click(screen.getByRole("button", { name: "刷新核对状态" }));
    expect(screen.getByRole("link", { name: "MCP 接入与调用" })).toHaveAttribute("href", "/ai-access");
    expect(screen.getByLabelText("当前返回上下文")).toHaveTextContent(JSON.stringify({ reportUrl, dailyUrl }));
  });
});
