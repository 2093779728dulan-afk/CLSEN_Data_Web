import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RoutePageBoundary } from "./RoutePageBoundary";

it("keeps a failed page bounded without retrying and permits another route", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const failed = vi.fn(() => { throw new Error("chunk unavailable"); });
  function BrokenPage() { return failed(); }
  try {
    const view = render(<RoutePageBoundary path="/stores"><BrokenPage /></RoutePageBoundary>);
    expect(screen.getByText("页面暂时无法打开")).toBeVisible();
    expect(screen.getByRole("button", { name: "重新加载页面" })).toBeEnabled();
    const attempts = failed.mock.calls.length;
    view.rerender(<RoutePageBoundary path="/stores"><BrokenPage /></RoutePageBoundary>);
    expect(failed).toHaveBeenCalledTimes(attempts);
    view.rerender(<RoutePageBoundary path="/home"><h1>库存变动总表</h1></RoutePageBoundary>);
    expect(screen.getByRole("heading", { name: "库存变动总表" })).toBeVisible();
  } finally { log.mockRestore(); }
});
