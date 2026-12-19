import type { Stats } from "../../lib/bindings";
import { exercisesWord, minutesWord, plural } from "../today/model";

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

const answersWord = (n: number) => plural(n, "ответ", "ответа", "ответов");
const hoursWord = (n: number) => plural(n, "час", "часа", "часов");
export const daysInRow = (n: number) => `${n} ${plural(n, "день", "дня", "дней")} подряд`;

/** "6 часов 12 минут", "40 минут" */
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} ${minutesWord(m)}`;
  return m ? `${h} ${hoursWord(h)} ${m} ${minutesWord(m)}` : `${h} ${hoursWord(h)}`;
}

/** The headline: what half a year of study adds up to. */
export function headline(stats: Stats): string {
  if (!stats.reviews) return "Здесь появится история ваших повторений";
  return `За полгода ${stats.reviews} ${answersWord(stats.reviews)}, ${duration(stats.minutes)} занятий`;
}

export function recallText(recall: number | null): string {
  if (recall === null)
    return "Доля вспомненного появится, когда упражнения вернутся на повторение.";
  return `За последние 30 дней вы вспомнили ${Math.round(recall * 100)}% упражнений, вернувшихся на повторение.`;
}

export function cellLabel(cell: Cell): string {
  const day = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" }).format(cell.date);
  return cell.count ? `${day}: ${cell.count} ${answersWord(cell.count)}` : `${day}: без занятий`;
}

/** Forecast day names: "сегодня", "завтра", then weekday and date. */
export function forecastDay(i: number, today: Date): string {
  if (i === 0) return "Сегодня";
  if (i === 1) return "Завтра";
  const d = new Date(today.getTime() + i * DAY);
  return new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric" }).format(d);
}

export function forecastText(forecast: readonly number[]): string {
  const week = forecast.slice(0, 7).reduce((a, b) => a + b, 0);
  if (!week) return "На этой неделе повторять нечего.";
  return `За неделю вернётся ${week} ${exercisesWord(week)}.`;
}
