import type { SalesAnalysis } from "./salesAnalysisApi";

type Reason = SalesAnalysis["return_reasons"][number];
export function analysisGroups(value: SalesAnalysis) {
  const groups = new Map<string, { key: string; label: string; skuIds: Set<string>; returns: number | null; partial: boolean; observedPeriods: number; reasons: Map<string | null, Reason> }>();
  for (const period of value.periods) for (const group of period.groups ?? []) {
    let result = groups.get(group.key);
    if (!result) {
      result = { key: group.key, label: group.label, skuIds: new Set(), returns: null, partial: false, observedPeriods: 0, reasons: new Map() };
      groups.set(group.key, result);
    }
    for (const id of group.sku_ids) result.skuIds.add(id);
    const metric = group.metrics.returns;
    if (metric.value !== null && ["observed", "zero"].includes(metric.value_state)) {
      result.returns = (result.returns ?? 0) + Number(metric.value);
      result.observedPeriods++;
    }
    result.partial ||= metric.is_partial || metric.source_completeness !== "complete" || group.unresolved_return_rows > 0;
    for (const reason of group.return_reasons) {
      const old = result.reasons.get(reason.code);
      result.reasons.set(reason.code, { ...reason, quantity: (old?.quantity ?? 0) + reason.quantity });
    }
  }
  return [...groups.values()].map(group => ({ ...group, skuIds: [...group.skuIds], partial: group.partial || group.observedPeriods < value.periods.length,
    reasons: [...group.reasons.values()].sort((a, b) => b.quantity - a.quantity || JSON.stringify(a.code).localeCompare(JSON.stringify(b.code))).map(reason => ({ ...reason, share_of_observed_returns: group.returns ? String(reason.quantity / group.returns) : null })) }));
}
