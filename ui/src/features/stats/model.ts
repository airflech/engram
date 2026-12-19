import type { Stats } from "../../lib/bindings";
import { t } from "../../i18n";

const DAY = 86_400_000;

export interface Cell {
  date: Date;
  count: number;
  /** Ink density 0 (nothing) to 4 (a heavy day for this learner). */
  level: 0 | 1 | 2 | 3 | 4;
}

/**
 * Days as weeks of the calendar, Monday first; days before the first and
 * after today are `null`, so every column has seven rows.
 */
export function weeks(activity: readonly number[], today: Date): (Cell | null)[][] {
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  start.setTime(start.getTime() - (activity.length - 1) * DAY);
  const max = Math.max(0, ...activity);
  const cells: (Cell | null)[] = activity.map((count, i) => ({
    date: new Date(start.getTime() + i * DAY),
    count,
    level: count === 0 ? 0 : (Math.min(4, Math.ceil((count / max) * 4)) as 1 | 2 | 3 | 4),
  }));
  const lead = (start.getDay() + 6) % 7;
  const padded = [...Array<null>(lead).fill(null), ...cells];
  while (padded.length % 7) padded.push(null);
  const out: (Cell | null)[][] = [];
  for (let i = 0; i < padded.length; i += 7) out.push(padded.slice(i, i + 7));
  return out;
}

export const daysInRow = (n: number) => t().today.streak(n);

/** "6 часов 12 минут", "40 минут" */
export const duration = (minutes: number): string => t().stats.duration(minutes);

/** The headline: what half a year of study adds up to. */
export const headline = (stats: Stats): string =>
  t().stats.headline(stats.reviews, duration(stats.minutes));

export const recallText = (recall: number | null): string => t().stats.recall(recall);

export function cellLabel(cell: Cell): string {
  const day = new Intl.DateTimeFormat(t().tag, { day: "numeric", month: "long" }).format(cell.date);
  return t().stats.cell(day, cell.count);
}

/** Forecast day names: "сегодня", "завтра", then weekday and date. */
export function forecastDay(i: number, today: Date): string {
  if (i === 0) return t().stats.todayDay;
  if (i === 1) return t().stats.tomorrow;
  const d = new Date(today.getTime() + i * DAY);
  return new Intl.DateTimeFormat(t().tag, { weekday: "short", day: "numeric" }).format(d);
}

export function forecastText(forecast: readonly number[]): string {
  return t().stats.forecastText(forecast.slice(0, 7).reduce((a, b) => a + b, 0));
}
