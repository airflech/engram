import { mix } from "./color";
import type { Palette } from "./palette";

/** Predicted probability of recall now, from 0 to 1. */
export type Retention = number;

/** Ink color for text whose memory is at `retention`: fresh ink at 1, faded at 0. */
export function retentionInk(retention: Retention, palette: Palette): string {
  return mix(palette.inkFaded, palette.ink, retention);
}

/** Plain-language state of a memory, for labels and screen readers. */
export function retentionLabel(retention: Retention): string {
  if (retention >= 0.85) return "держится крепко";
  if (retention >= 0.6) return "начинает бледнеть";
  if (retention >= 0.35) return "бледнеет";
  return "почти забыто";
}

/** "вспомните с вероятностью 72%" */
export function retentionPercent(retention: Retention): string {
  return `${Math.round(Math.min(1, Math.max(0, retention)) * 100)}%`;
}
