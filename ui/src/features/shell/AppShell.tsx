import { useId, useState, type ReactNode } from "react";
import { Logo } from "../../design-system/components";
import s from "./AppShell.module.css";
import { t } from "../../i18n";

export interface AppShellProps {
  /** Identifies the open page; the topic list folds again when it changes. */
  page?: string;
  sidebar: ReactNode;
  children: ReactNode;
  /** A quiet line above the work, e.g. that this is demo data. */
  notice?: string;
  /** A new version, with a way to install it. */
  update?: { text: string; action: string; onAction: () => void };
}

/** Window layout: topic tree on the left, the work on the right. */
export function AppShell({ page = "", sidebar, children, notice, update }: AppShellProps) {
  // In a narrow window the topics fold behind a button, so the work stays in view.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === page;
  const topics = useId();
  return (
    <div className={s.shell}>
      <a className={s.skip} href="#main">
        {t().app.skip}
      </a>
      <nav className={s.sidebar} aria-label={t().app.topicsNav}>
        <div className={s.head}>
          <div className={s.brand}>
            <Logo />
          </div>
          <button
            type="button"
            className={s.toggle}
            aria-expanded={open}
            aria-controls={topics}
            onClick={() => setOpenOn(open ? null : page)}
          >
            {t().app.topicsMenu}
          </button>
        </div>
        <div id={topics} className={s.topics} data-open={open ? "" : undefined}>
          {sidebar}
        </div>
      </nav>
      <main id="main" className={s.main} tabIndex={-1}>
        {notice && (
          <p className={s.notice} role="note">
            {notice}
          </p>
        )}
        {update && (
          <p className={s.notice} role="note">
            {update.text}.{" "}
            <button type="button" className={s.noticeAction} onClick={update.onAction}>
              {update.action}
            </button>
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
