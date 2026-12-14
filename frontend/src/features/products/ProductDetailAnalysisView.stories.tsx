import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ProductDetailAnalysisView } from "./ProductDetailAnalysisView";
import { analysisFixture } from "./ProductDetailAnalysisView.fixtures";
import type { AnalysisQuery } from "./salesAnalysisApi";

type Scenario = "reference" | "read-only" | "partial" | "no-reports" | "empty-variants" | "loading" | "refreshing" | "read-failure" | "access-denied" | "color-failure";
function DetailStory({ scenario }: { scenario: Scenario }) {
  const [query, setQuery] = useState<AnalysisQuery>({ from: "2026-11-23", to: "2026-11-29", grain: "week", dimension: scenario === "color-failure" ? "color" : "total", return_basis: "event_date" });
  const [failed, setFailed] = useState(scenario === "read-failure" || scenario === "color-failure");
  const data = analysisFixture(query, scenario);
  const failure = failed ? { message: "示例读取失败，请按原条件重试。", retry: true } : scenario === "access-denied" ? { message: "当前账号没有读取此商品分析的权限。", retry: false } : undefined;
  return <AuthzGenerationProvider boundary={{ principalId: 900, roles: ["viewer"], siteId: 1, siteConfigVersionId: 1 }} onRevoked={() => undefined}><MemoryRouter><ProductDetailAnalysisView query={query} today="2026-12-02" styleId="501" listTarget="/products?search=10001" response={scenario === "loading" || failure ? undefined : data} skuOptions={data.variants} failure={failure}
    loading={scenario === "loading" || scenario === "refreshing"} onUpdate={change => setQuery(current => ({ ...current, ...change }))} onRetry={() => setFailed(false)} /></MemoryRouter></AuthzGenerationProvider>;
}
const meta = { title: "Pages/Product Detail", component: DetailStory, parameters: { layout: "fullscreen" }, args: { scenario: "reference" } } satisfies Meta<typeof DetailStory>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Reference: Story = {};
export const ReadOnly: Story = { args: { scenario: "read-only" } };
export const Partial: Story = { args: { scenario: "partial" } };
export const NoReports: Story = { args: { scenario: "no-reports" } };
export const EmptyVariants: Story = { args: { scenario: "empty-variants" } };
export const Loading: Story = { args: { scenario: "loading" } };
export const Refreshing: Story = { args: { scenario: "refreshing" } };
export const ReadFailure: Story = { args: { scenario: "read-failure" } };
export const AccessDenied: Story = { args: { scenario: "access-denied" } };

// Color grouping is now part of the analysis request, using its shared retry path.
export const ColorFailure: Story = { args: { scenario: "color-failure" } };
