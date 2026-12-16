import { describe, expect, it } from "vitest";
import { analysisFixture } from "./ProductDetailAnalysisView.fixtures";
import { analysisGroups } from "./analysisGroups";
import { reasonCategory, reasonCategoryTotals } from "./returnReasonCategories";

describe("group return facts", () => {
  it("merges disjoint periods by stable key and original reason including null", () => {
    const value = analysisFixture({ from: "2026-09-01", to: "2026-09-30", dimension: "color", return_basis: "report_date" });
    const first = value.periods[0]!;
    value.periods.push(structuredClone(first));
    const groups = analysisGroups(value);
    expect(groups).toHaveLength(first.groups!.length);
    for (const group of groups) {
      const original = first.groups!.find(item => item.key === group.key)!;
      expect(group.returns).toBe(Number(original.metrics.returns.value) * 2);
      expect(group.skuIds).toEqual(original.sku_ids);
      expect(group.reasons.reduce((n, reason) => n + reason.quantity, 0)).toBe(group.returns);
      expect(group.partial).toBe(false);
    }
    expect(groups.flatMap(group => group.reasons).some(reason => reason.code === null)).toBe(true);
  });
  it("retains unknown and marks missing periods partial without manufacturing zero", () => {
    const value = analysisFixture({ from: "2026-09-01", to: "2026-09-30", dimension: "color" });
    const group = value.periods[0]!.groups![0]!;
    Object.assign(group.metrics.returns, { value: null, value_state: "missing_report", source_completeness: "partial", is_partial: true });
    group.return_reasons = [];
    const result = analysisGroups(value)[0]!;
    expect(result.returns).toBeNull();
    expect(result.reasons).toEqual([]);
    expect(result.partial).toBe(true);
    const numeric = value.periods[0]!.groups![1]!;
    value.periods.push({ ...structuredClone(value.periods[0]!), groups: [] });
    expect(analysisGroups(value).find(item => item.key === numeric.key)?.partial).toBe(true);
  });
  it("business reading conserves quantities and leaves ambiguous codes for review", () => {
    const reasons = [{ code: "QUALITY_UNACCEPTABLE", quantity: 3 }, { code: "UNDELIVERABLE_UNKNOWN", quantity: 2 }, { code: "SWITCHEROO", quantity: 1 }, { code: null, quantity: 2 }, { code: "FUTURE_CODE", quantity: 4 }];
    expect(reasonCategory("SWITCHEROO")).toBe("待核对");
    expect(reasonCategoryTotals(reasons).reduce((n, [, quantity]) => n + quantity, 0)).toBe(12);
    expect(reasonCategoryTotals(reasons)).toContainEqual(["待核对", 7]);
  });
});
