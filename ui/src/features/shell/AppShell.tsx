import type { ReactNode } from "react";
import s from "./AppShell.module.css";
import { t } from "../../i18n";

export interface AppShellProps {
  sidebar: ReactNode;
  children: ReactNode;
  /** A quiet line above the work, e.g. that this is demo data. */
  notice?: string;
  /** A new version, with a way to install it. */
  update?: { text: string; action: string; onAction: () => void };
}

/** Window layout: topic tree on the left, the work on the right. */
export function AppShell({ sidebar, children, notice, update }: AppShellProps) {
  return (
    <div className={s.shell}>
      <a className={s.skip} href="#main">
        {t().app.skip}
      </a>
      <nav className={s.sidebar} aria-label={t().app.topicsNav}>
        <div className={s.brand}>engram</div>
        {sidebar}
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
