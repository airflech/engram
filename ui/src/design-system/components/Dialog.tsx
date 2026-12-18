import { useEffect, useId, useRef, type ReactNode } from "react";
import s from "./Dialog.module.css";

export interface DialogProps {
  open: boolean;
  title: string;
  /** Called on Escape, on the backdrop and by the caller's cancel button. */
  onClose: () => void;
  children: ReactNode;
  /** Buttons, main action last. */
  actions: ReactNode;
}

/** A modal dialog on the native <dialog>: focus is trapped and Escape closes it. */
export function Dialog({ open, title, onClose, children, actions }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={s.dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <div className={s.body}>
          <h2 id={titleId} className={s.title}>
            {title}
          </h2>
          <div className={s.content}>{children}</div>
          <div className={s.actions}>{actions}</div>
        </div>
      )}
    </dialog>
  );
}
