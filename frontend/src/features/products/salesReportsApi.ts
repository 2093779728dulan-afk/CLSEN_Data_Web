import type { components } from "../../api/generated";
import { requestApi } from "../../api/client";

export type SalesReport = components["schemas"]["SalesReportResponse"];
export type SalesAvailability = components["schemas"]["SalesAvailabilityResponse"];
export type ReportQuery = components["schemas"]["SalesReportQuery"];
export type ReportSources = components["schemas"]["SalesReportSourcesResponse"];
export type ReportCalendar = components["schemas"]["SalesReportCalendarResponse"];

export function reportParameters(query: Partial<ReportQuery>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value == null) continue;
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, String(item));
  }
  return params;
}
export function readReport(query: Partial<ReportQuery>, signal?: AbortSignal) {
  return requestApi<SalesReport>(`/api/dashboard/sales-report?${reportParameters(query)}`, { signal });
}
export function readReportSources(query: Partial<ReportQuery>, signal?: AbortSignal) {
  return requestApi<ReportSources>(`/api/dashboard/sales-report?${reportParameters({ ...query, view: "sources" })}`, { signal });
}
export function readReportCalendar(query: Partial<ReportQuery>, signal?: AbortSignal) {
  return requestApi<ReportCalendar>(`/api/dashboard/sales-report?${reportParameters({ ...query, view: "calendar" })}`, { signal });
}

export type BriefReport = components["schemas"]["SalesReportBriefResponse"];
export function readReportBrief(query: Partial<ReportQuery>, signal?: AbortSignal) {
  return requestApi<BriefReport>(`/api/dashboard/sales-report?${reportParameters({ ...query, view: "brief" })}`, { signal });
}

export type ReportQuality = components["schemas"]["SalesReportQualityResponse"];
export type ReportRanking = components["schemas"]["SalesReportRankingResponse"];
export function readReportRanking(query: Partial<ReportQuery>, signal?: AbortSignal) {
  return requestApi<ReportRanking>(`/api/dashboard/sales-report?${reportParameters({ ...query, view: "ranking" })}`, { signal });
}
export function readReportQuality(query: Partial<ReportQuery>, signal?: AbortSignal) {
  return requestApi<ReportQuality>(`/api/dashboard/sales-report?${reportParameters({ ...query, view: "quality" })}`, { signal });
}
