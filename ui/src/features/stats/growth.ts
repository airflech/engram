import type { TodaySummary } from "../../lib/bindings";
import { t } from "../../i18n";
import { strokesOf, type LibraryStroke } from "../library/print";

export interface GrowthStep {
  label: string;
  count: number;
  strokes: LibraryStroke[];
  /** Width next to the largest print, 0..1. */
  size: number;
}

const MONTHS = 4;

/** The print as it was at the end of each of the last months, and now. */
export function growthOf(summary: TodaySummary, today: Date): GrowthStep[] {
  const total = summary.print.length;
  const steps: GrowthStep[] = [];
  for (let back = MONTHS - 1; back >= 0; back--) {
    const end = new Date(today.getFullYear(), today.getMonth() - back + 1, 1);
    const there = summary.print.filter((m) => back === 0 || new Date(m.createdAt) < end);
    // A month that added nothing would only repeat the print before it.
    if (!there.length || there.length === steps.at(-1)?.count) continue;
    const ids = new Set(there.map((m) => m.exerciseId));
    const month = new Intl.DateTimeFormat(t().tag, { month: "long" }).format(
      new Date(end.getTime() - 1),
    );
    steps.push({
      label:
        back === 0 ? t().stats.now : month.charAt(0).toLocaleUpperCase(t().tag) + month.slice(1),
      count: there.length,
      // Whole lines: this shows how much there was, not how well it was remembered.
      strokes: strokesOf(summary, {
        where: (m) => ids.has(m.exerciseId),
        recalled: new Map(there.map((m) => [m.exerciseId, 1])),
      }),
      size: Math.max(0.3, Math.sqrt(there.length / total)),
    });
  }
  return steps;
}
