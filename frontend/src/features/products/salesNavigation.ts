/** Navigation context only; it never determines business authorization. */
export const isAiAccessPath = (path: string) => path === "/ai-access" || path === "/products/identities";
const analysisUrl = (value: unknown): value is string => typeof value === "string" && /^\/products(?:\/(?:reports|daily|availability|[1-9][0-9]*))?(?:\?|$)/.test(value);
const reportUrl = (value: unknown): value is string => typeof value === "string" && /^\/products(?:\/reports)?(?:\?|$)/.test(value) && !/(?:^|[?&])(from|to)=/.test(value);
const dailyUrl = (value: unknown): value is string => typeof value === "string" && /^\/products\/daily(?:\?|$)/.test(value);

export function salesNavigation(location: { pathname: string; search: string; state: unknown }, resolvedDailyUrl?: string) {
  const state = location.state && typeof location.state === "object" ? location.state as Record<string, unknown> : {};
  const current = `${location.pathname}${location.search}`;
  const isDaily = location.pathname === "/products/daily" || location.pathname === "/products" && /(?:^|[?&])(from|to)=/.test(location.search);
  const isReport = !isDaily && ["/products", "/products/reports"].includes(location.pathname);
  return {
    isDaily, isReport,
    context: {
      reportUrl: isReport ? current : reportUrl(state.reportUrl) ? state.reportUrl : "/products/reports",
      dailyUrl: isDaily ? `/products/daily${location.search}` : dailyUrl(resolvedDailyUrl) ? resolvedDailyUrl : dailyUrl(state.dailyUrl) ? state.dailyUrl : "/products/daily",
      analysisReturnUrl: analysisUrl(current) ? current : analysisUrl(state.analysisReturnUrl) ? state.analysisReturnUrl : reportUrl(state.reportUrl) ? state.reportUrl : "/products",
    },
  };
}
