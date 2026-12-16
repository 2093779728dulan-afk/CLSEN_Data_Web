import type { ReactNode } from "react";
import { SalesCenterNavigation } from "./SalesCenterNavigation";
import css from "./SalesCenterHeader.module.css";

/** Keep the module title and tabs in the same rows on every center page. */
export function SalesCenterHeader({ title, actions, dailyUrl }: { title: string; actions?: ReactNode; dailyUrl?: string }) {
  return <header className={css.header} data-sales-center-header>
    <div className={css.titleRow}><h1>{title}</h1>{actions && <div className={css.actions}>{actions}</div>}</div>
    <SalesCenterNavigation dailyUrl={dailyUrl} />
  </header>;
}
