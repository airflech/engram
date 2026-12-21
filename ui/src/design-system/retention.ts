import { t } from "../i18n";

/** Predicted probability of recall now, from 0 to 1. */
export type Retention = number;

/** Plain-language state of a memory, for labels and screen readers. */
export function retentionLabel(retention: Retention): string {
  const r = t().retention;
  if (retention >= 0.85) return r.strong;
  if (retention >= 0.6) return r.starting;
  if (retention >= 0.35) return r.fading;
  return r.almostGone;
}

/** "вспомните с вероятностью 72%" */
export function retentionPercent(retention: Retention): string {
  return `${Math.round(Math.min(1, Math.max(0, retention)) * 100)}%`;
}
