import type { CSSProperties } from "react";
import { retentionPercent, type Retention } from "../retention";
import s from "./Trace.module.css";

/**
 * The signature mark of the design: a stroke of ink that is solid as far as
 * the memory holds and breaks into faint dashes where it has faded.
 */
export function Trace({ retention }: { retention: Retention }) {
  const pct = Math.min(1, Math.max(0, retention)) * 100;
  return (
    <div
      className={s.trace}
      role="img"
      aria-label={`Вспомните с вероятностью ${retentionPercent(retention)}`}
      style={{ "--solid": `${pct}%` } as CSSProperties}
    />
  );
}
