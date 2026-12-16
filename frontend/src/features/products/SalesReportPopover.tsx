import * as Popover from "@radix-ui/react-popover";
import type { ReactElement, ReactNode } from "react";
import { X } from "lucide-react";
import css from "./SalesReports.module.css";
import theme from "./SalesWorkspace.module.css";

export function SalesReportPopover({ label, open, onOpenChange, trigger, children, wide = false }: {
  label: string; open: boolean; onOpenChange: (open: boolean) => void;
  trigger: ReactElement; children: ReactNode; wide?: boolean;
}) {
  return <Popover.Root open={open} onOpenChange={onOpenChange}>
    <Popover.Trigger asChild>{trigger}</Popover.Trigger>
    <Popover.Portal><Popover.Content aria-label={label} align="end" sideOffset={10} collisionPadding={16}
      className={`${theme.workspace} ${css.popover} ${wide ? css.popoverWide : ""}`}>
      <Popover.Close className={css.popoverClose} aria-label={`关闭${label}`}><X size={18} /></Popover.Close>
      {children}
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
