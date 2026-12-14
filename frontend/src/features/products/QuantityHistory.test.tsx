import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SalesReport } from "./salesReportsApi";
import { QuantityHistory } from "./SalesQuantityChart";

function periods(): SalesReport["periods"] {
  return [null, 0, 1234567].map((units, index) => ({
    window: { period_id: `2026-W${index + 1}`, label: `2026-W${index + 1}`, from_date: "2026-01-01", to_date: "2026-01-07" },
    facts: { values: { units, returns: index + 1 }, quality: { units: { is_partial: index !== 1 }, returns: { is_partial: false } } },
  })) as SalesReport["periods"];
}

describe("quantity card history", () => {
  it("shows quantities directly, keeping unknown, real zero and partial observations distinct", () => {
    render(<QuantityHistory periods={periods()} metric="units" />);
    const history = screen.getByRole("region", { name: "销量历史期间数量，可横向滚动" });
    expect(within(history).getAllByRole("term").map(node => node.textContent)).toEqual(["2026-W1", "2026-W2", "2026-W3"]);
    const values = within(history).getAllByRole("definition");
    expect(values[0]).toHaveTextContent(/^未知$/);
    expect(values[1]).toHaveTextContent(/^0$/);
    expect(values[2]).toHaveTextContent("1,234,567");
    expect(values[2]).toHaveTextContent("部分数据");
    expect(screen.getByText("* 部分数据")).toBeVisible();
    expect(history).toHaveAttribute("tabindex", "0");
  });

  it("uses return quantities and their own quality without inheriting the sales flag", () => {
    render(<QuantityHistory periods={periods()} metric="returns" />);
    const history = screen.getByRole("region", { name: "退货历史期间数量，可横向滚动" });
    expect(within(history).getAllByRole("definition").map(node => node.textContent)).toEqual(["1", "2", "3"]);
    expect(screen.queryByText("* 部分数据")).not.toBeInTheDocument();
  });

  it("keeps every selected period instead of silently truncating a long history", () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({ ...periods()[0]!, window: { ...periods()[0]!.window, period_id: `period-${index}`, label: `期间 ${index + 1}` } }));
    render(<QuantityHistory periods={rows} metric="units" />);
    expect(screen.getAllByRole("definition")).toHaveLength(12);
    expect(screen.getByText("近12期 · 件")).toBeVisible();
    expect(screen.getByText("期间 12")).toBeVisible();
  });

  it("explains when the report has no history periods", () => {
    render(<QuantityHistory periods={[]} metric="units" />);
    expect(screen.getByText("暂无历史期间")).toBeVisible();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});
