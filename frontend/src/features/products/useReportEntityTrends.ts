import { useEffect, useState } from "react";
import { ApiRequestError } from "../../api/client";
import { readReport, type SalesReport } from "./salesReportsApi";

// A narrower selection has its own source_reference. Compare its underlying
// source versions before attaching its facts to the unchanged parent report.
function sourceVersions(value: SalesReport) {
  const p = value.provenance;
  return JSON.stringify([value.site_id, value.report_source_scope_id, value.as_of,
    p.catalog_version_id, p.return_dedup_snapshot_id, p.site_config_version_id,
    p.publication_members_digest, p.latest_business_report_date, p.latest_return_report_date,
    value.platform_identity_review, value.periods.map(period => period.window)]);
}

export function useReportEntityTrends(value: SalesReport | undefined, scope: string, ids: string[], periods: string[]) {
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; entities: SalesReport["entities"] }>();
  const [failure, setFailure] = useState<{ key: string; message: string; retryable: boolean }>();
  const missing = value?.entities.filter(entity => ids.includes(entity.entity_id)
    && periods.some(id => !Object.hasOwn(entity.periods, id))) ?? [];
  const key = JSON.stringify([scope, ids, periods, retry]);
  useEffect(() => {
    if (!value || !missing.length || loaded?.key === key) return;
    const controller = new AbortController();
    const selected = value.entities.filter(entity => ids.includes(entity.entity_id));
    const sku = value.query.dimension === "sku";
    void readReport({ ...value.query, expected_source: undefined, expected_snapshot: undefined,
      style_ids: sku ? undefined : selected.map(entity => entity.style_id),
      sku_ids: sku ? selected.map(entity => entity.sku_id!) : undefined,
      entity_trend: true, entity_periods: "all", include_reason_rankings: false,
    }, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (sourceVersions(result) !== sourceVersions(value)) {
        throw new ApiRequestError(409, "analytics_revision_conflict", "来源已变化，请刷新报告。");
      }
      if (selected.some(entity => !result.entities.some(item => item.entity_id === entity.entity_id
        && item.style_id === entity.style_id && item.sku_id === entity.sku_id
        && periods.every(id => Object.hasOwn(item.periods, id))))) {
        throw new Error("对象走势未完整读取，请重新读取。");
      }
      setLoaded({ key, entities: result.entities }); setFailure(undefined);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const blocked = error instanceof ApiRequestError && [401, 403, 409].includes(error.status);
      setFailure({ key, retryable: !blocked, message: blocked ? error.message : "对象走势读取失败，请重试。" });
    });
    return () => controller.abort();
    // key contains the exact selection, required periods and authorization scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, value, loaded?.key]);
  const ready = !missing.length || loaded?.key === key;
  const error = !ready && failure?.key === key ? failure : undefined;
  const entities = loaded?.key === key ? loaded.entities : [];
  return { value: value && ready ? { ...value, entities: value.entities.map(entity => {
    const extra = entities.find(item => item.entity_id === entity.entity_id);
    return extra ? { ...entity, periods: { ...entity.periods, ...extra.periods } } : entity;
  }) } : undefined, loading: Boolean(value && !ready && !error), error, retry: () => setRetry(n => n + 1) };
}
