import { forwardRef, type ReactNode } from "react";
import { Button, LinkButton, Tooltip } from "../../design-system";
import type { ButtonProps } from "../../design-system/Button";
import type { LinkButtonProps } from "../../design-system/LinkButton";
import css from "./SalesReports.module.css";

type IconLabel = { label: string; icon: ReactNode; count?: number };

/** Local adapters keep the existing buttons, Radix triggers and accessible names. */
export const SalesIconButton = forwardRef<HTMLButtonElement, Omit<ButtonProps, "children"> & IconLabel>(
  function SalesIconButton({ label, icon, count, className, ...props }, ref) {
    return <Tooltip content={label}><Button {...props} ref={ref} aria-label={label} title={label} icon={icon}
      className={`${css.iconAction} ${count == null ? "" : css.countAction} ${className ?? ""}`}>
      {count == null ? undefined : <span className={css.actionCount}>{count}</span>}
    </Button></Tooltip>;
  },
);

export function SalesIconLink({ label, icon, className, ...props }: Omit<LinkButtonProps, "children"> & Omit<IconLabel, "count">) {
  return <Tooltip content={label}><LinkButton {...props} aria-label={label} title={label} icon={icon}
    className={`${css.iconAction} ${className ?? ""}`} /></Tooltip>;
}
