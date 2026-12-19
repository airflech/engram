import { t } from "../i18n";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A span of time in words, rounded the way a person would say it: "10 минут", "4 дня", "2 месяца". */
export function inWords(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < HOUR) {
    const n = Math.max(1, Math.round(s / MINUTE));
    return t().count.minutes(n);
  }
  if (s < DAY) {
    const n = Math.round(s / HOUR);
    return t().count.hours(n);
  }
  if (s < 30 * DAY) {
    const n = Math.round(s / DAY);
    return t().count.days(n);
  }
  if (s < 365 * DAY) {
    const n = Math.round(s / (30 * DAY));
    return t().count.months(n);
  }
  const n = Math.round((s / (365 * DAY)) * 10) / 10;
  return t().count.years(n);
}

/** Short form for a button: "1 мин", "6 мин", "3 ч", "4 дн", "2 мес", "1,5 г". */
export function short(seconds: number): string {
  const s = Math.max(0, seconds);
  const w = t().short;
  if (s < HOUR) return w.minutes(Math.max(1, Math.round(s / MINUTE)));
  if (s < DAY) return w.hours(Math.round(s / HOUR));
  if (s < 30 * DAY) return w.days(Math.round(s / DAY));
  if (s < 365 * DAY) return w.months(Math.round(s / (30 * DAY)));
  return w.years(Math.round((s / (365 * DAY)) * 10) / 10);
}
