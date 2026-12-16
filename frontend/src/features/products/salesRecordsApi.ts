import { requestApi } from "../../api/client";
import type { components, operations } from "../../api/generated";

export type SalesRecords = components["schemas"]["SalesRecordsResponse"];
export type RecordsQuery = operations["sales_records_api_dashboard_sales_records_get"]["query"];
export function readSalesRecords(query: RecordsQuery, signal?: AbortSignal) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value == null) continue;
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, String(item));
  }
  return requestApi<SalesRecords>(`/api/dashboard/sales-records?${params}`, { signal });
}
