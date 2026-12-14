import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { ProductLedgerPage } from "./ProductLedgerPage";
import { SalesReportsPage } from "./SalesReportsPage";
import css from "./SalesWorkspace.module.css";

export function SalesWorkspace({ children }: { children: ReactNode }) {
  return <div className={css.workspace}>{children}</div>;
}

/** Preserve existing bookmarked daily filters; unfiltered entry opens the dashboard. */
export function SalesEntry({ today }: { today: string }) {
  const [params] = useSearchParams();
  return params.has("from") || params.has("to")
    ? <ProductLedgerPage today={today} /> : <SalesReportsPage today={today} />;
}
