import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SalesReport } from "./salesReportsApi";
import { ReportReturnReasons } from "./SalesReportCharts";

vi.mock("react-apexcharts", () => ({ default: () => <span data-testid="reason-chart" /> }));

function sample(count: number, total?: number | null): SalesReport {
  const returns = total === undefined ? count * (count + 1) / 2 : total;
  return { current_period_id: "current", periods: [{ window: { period_id: "current" }, facts: {
    values: { returns }, return_reasons: Array.from({ length: count }, (_, i) => ({ code: i === count - 1 ? null : `R-${i}`, label: i === count - 1 ? "未说明原因" : `原因${i}`, quantity: count - i, share_of_observed_returns: returns ? String((count - i) / returns) : null })),
  } }] } as unknown as SalesReport;
}

describe("return reason composition", () => {
  it.each([1, 2, 6, 7, 18, 50])("keeps a chart with %i original categories and conserves displayed quantities", async count => {
    render(<ReportReturnReasons value={sample(count)} onSelectReason={vi.fn()} />);
    await screen.findByTestId("reason-chart");
    expect(screen.getByRole("img", { name: "退货原因占比" })).toBeVisible();
    const legend = screen.getByRole("list", { name: "退货原因排行" });
    expect(within(legend).getAllByRole("listitem")).toHaveLength(Math.min(6, count));
    if (count > 6) {
      const remainder = (count - 5) * (count - 4) / 2;
      expect(legend).toHaveTextContent(`其他 ${count - 5} 类${remainder.toLocaleString("zh-CN")} 件`);
    }
  });
  it("opens remaining reasons without selecting a synthetic code, then selects the actual null code", () => {
    const select = vi.fn(); render(<ReportReturnReasons value={sample(18)} onSelectReason={select} />);
    fireEvent.click(screen.getByRole("button", { name: "选择理由 其他 13 类" }));
    expect(select).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "退货原因明细" });
    expect(within(dialog).getByRole("table")).toHaveTextContent("未说明原因");
    expect(within(dialog).getAllByRole("row")).toHaveLength(14);
    fireEvent.click(within(dialog).getByRole("button", { name: "联动 未说明原因" }));
    expect(select).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("shows every original category and keeps unknown codes", () => {
    render(<ReportReturnReasons value={sample(50)} />);
    fireEvent.click(screen.getByRole("button", { name: "全部原因 · 50 类" }));
    const dialog = screen.getByRole("dialog", { name: "退货原因明细" });
    expect(within(dialog).getAllByRole("row")).toHaveLength(51);
    expect(dialog).toHaveTextContent("R-48");
  });
  it("highlights the other slice while naming the selected original reason", () => {
    render(<ReportReturnReasons value={sample(18)} selectedCode="R-10" onSelectReason={vi.fn()} />);
    expect(screen.getByRole("button", { name: "选择理由 其他 13 类" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("已选：原因10")).toBeVisible();
  });
  it.each([0, null])("keeps zero and unknown distinct (%s)", total => {
    render(<ReportReturnReasons value={sample(0, total)} />);
    expect(screen.queryByRole("img", { name: "退货原因占比" })).not.toBeInTheDocument();
    expect(screen.getByText(total === 0 ? "已观察退货 0 件" : "暂无已观察退货原因")).toBeVisible();
  });
  it("uses original codes to break equal-quantity ties without merging unknown and null reasons", () => {
    const value = sample(7);
    const facts = value.periods[0]!.facts;
    facts.values.returns = 7;
    facts.return_reasons.forEach(row => { row.quantity = 1; row.share_of_observed_returns = String(1 / 7); });
    facts.return_reasons.reverse();
    render(<ReportReturnReasons value={value} onSelectReason={vi.fn()} />);
    const legend = screen.getByRole("list", { name: "退货原因排行" });
    expect(within(legend).getAllByRole("listitem")[0]).toHaveTextContent("原因0");
    fireEvent.click(screen.getByRole("button", { name: "选择理由 其他 2 类" }));
    const dialog = screen.getByRole("dialog", { name: "退货原因明细" });
    expect(dialog).toHaveTextContent("R-5");
    expect(dialog).toHaveTextContent("未说明原因");
  });
});
