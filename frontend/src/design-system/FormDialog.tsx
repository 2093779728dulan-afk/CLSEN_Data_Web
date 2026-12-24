import type { FormEventHandler, ReactNode } from "react";
import { Dialog, type DialogProps } from "./Dialog";
import styles from "./FormDialog.module.css";

export type FormDialogProps = DialogProps & {
  actions: ReactNode;
  onSubmit?: FormEventHandler<HTMLFormElement>;
};

/** Shared form/confirmation layout; permissions and unsaved changes stay with the caller. */
export function FormDialog({ children, actions, onSubmit, contentClassName = "", ...props }: FormDialogProps) {
  return <Dialog {...props} contentClassName={`${styles.dialog} ${contentClassName}`}>
    <form className={styles.form} onSubmit={onSubmit ?? (event => event.preventDefault())}>
      <div className={styles.fields}>{children}</div>
      <footer className={styles.actions}>{actions}</footer>
    </form>
  </Dialog>;
}
