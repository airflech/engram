import type { ReactNode } from "react";
import s from "./Kbd.module.css";

export function Kbd({ children, onInk = false }: { children: ReactNode; onInk?: boolean }) {
  return <kbd className={onInk ? `${s.kbd} ${s.onInk}` : s.kbd}>{children}</kbd>;
}
