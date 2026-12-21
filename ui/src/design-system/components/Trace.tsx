import type { CSSProperties } from "react";
import { WHOLE } from "../print";
import { retentionPercent, type Retention } from "../retention";
import s from "./Trace.module.css";
import { t } from "../../i18n";

/**
 * One stroke of the memory print laid out straight: solid as far as the
 * memory holds, then dots. Takes the colour of `--topic`.
 */
export function Trace({ retention, quiet }: { retention: Retention; quiet?: boolean }) {
  const pct = Math.min(1, Math.max(0, retention)) * 100;
  return (
    <div
      className={s.trace}
      {...(quiet
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": t().retention.chance(retentionPercent(retention)) })}
      style={{ "--solid": retention >= WHOLE ? "100%" : `${pct * 0.85}%` } as CSSProperties}
    />
  );
}
