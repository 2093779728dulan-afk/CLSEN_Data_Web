import { requestApi } from "../../api/client";
import type { components, operations } from "../../api/generated";

export type SalesAnalysis = components["schemas"]["SalesAnalysisResponse"];
export type AnalysisQuery = operations["sales_analysis_api_dashboard_styles__style_id__analysis_get"]["query"];
export type FieldDirectory = {
  fields: Array<{ report_type: "business_report" | "return_report"; key: string;
    source_header: string; source_type: string; access: string; unit: string | null }>;
};

export function loadSalesAnalysis(styleId: string, query: AnalysisQuery, signal?: AbortSignal): Promise<SalesAnalysis> {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) parameters.set(key, String(value));
  }
  return requestApi<SalesAnalysis>(`/api/dashboard/styles/${encodeURIComponent(styleId)}/analysis?${parameters}`, { signal });
}

export function loadAnalysisFields(signal?: AbortSignal): Promise<FieldDirectory> {
  return requestApi<FieldDirectory>("/api/dashboard/analysis-fields", { signal });
}

export type PreviewQuery = operations["sales_analysis_preview_api_dashboard_styles__style_id__analysis_preview_get"]["query"];
export function loadSalesPreview(styleId: string, query: PreviewQuery, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) parameters.set(key, String(value));
  }
  return requestApi<Record<string, unknown>>(`/api/dashboard/styles/${encodeURIComponent(styleId)}/analysis-preview?${parameters}`, { signal });
}
