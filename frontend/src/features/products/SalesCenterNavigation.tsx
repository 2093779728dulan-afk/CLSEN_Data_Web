import { Link, useLocation } from "react-router-dom";
import { isAiAccessPath, salesNavigation } from "./salesNavigation";
import css from "./SalesReports.module.css";

export function SalesCenterNavigation({ dailyUrl: reportDailyUrl }: { dailyUrl?: string } = {}) {
  const location = useLocation();
  const { context, isDaily, isReport } = salesNavigation(location, reportDailyUrl);
  const ai = isAiAccessPath(location.pathname);
  const reportPending = isReport && !reportDailyUrl;
  const items: { label: string; to: string; active?: boolean }[] = ai ? [
    { label: "MCP 接入与调用", to: "/ai-access" },
    { label: "知识库身份核对", to: "/products/identities" },
  ] : [
    { label: "经营总览", to: context.reportUrl, active: isReport },
    { label: "数据明细", to: context.dailyUrl, active: isDaily },
    { label: "实际供数范围", to: "/products/availability" },
    { label: "多店汇总", to: "/products/stores" },
  ];
  return <nav className={css.navigation} aria-label={ai ? "AI 接入导航" : "经营数据核对导航"}>{items.map(item => item.label === "数据明细" && reportPending ? <span key={item.label} aria-disabled="true">{item.label}</span> : <Link key={item.label} to={item.to} state={context} aria-current={(item.active ?? location.pathname === item.to) ? "page" : undefined}>{item.label}</Link>)}</nav>;
}
