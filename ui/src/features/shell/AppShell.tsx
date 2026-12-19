import type { ReactNode } from "react";
import s from "./AppShell.module.css";

export interface AppShellProps {
  sidebar: ReactNode;
  children: ReactNode;
  /** A quiet line above the work, e.g. that this is demo data. */
  notice?: string;
}

/** Window layout: topic tree on the left, the work on the right. */
export function AppShell({ sidebar, children, notice }: AppShellProps) {
  return (
    <div className={s.shell}>
      <a className={s.skip} href="#main">
        К содержимому
      </a>
      <nav className={s.sidebar} aria-label="Темы">
        <div className={s.brand}>engram</div>
        {sidebar}
      </nav>
      <main id="main" className={s.main} tabIndex={-1}>
        {notice && (
          <p className={s.notice} role="note">
            {notice}
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
