import { plural } from "./plural";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A span of time in words, rounded the way a person would say it: "10 минут", "4 дня", "2 месяца". */
export function inWords(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < HOUR) {
    const n = Math.max(1, Math.round(s / MINUTE));
    return `${n} ${plural(n, "минута", "минуты", "минут")}`;
  }
  if (s < DAY) {
    const n = Math.round(s / HOUR);
    return `${n} ${plural(n, "час", "часа", "часов")}`;
  }
  if (s < 30 * DAY) {
    const n = Math.round(s / DAY);
    return `${n} ${plural(n, "день", "дня", "дней")}`;
  }
  if (s < 365 * DAY) {
    const n = Math.round(s / (30 * DAY));
    return `${n} ${plural(n, "месяц", "месяца", "месяцев")}`;
  }
  const n = Math.round((s / (365 * DAY)) * 10) / 10;
  return Number.isInteger(n)
    ? `${n} ${plural(n, "год", "года", "лет")}`
    : `${String(n).replace(".", ",")} года`;
}

/** Short form for a button: "1 мин", "6 мин", "3 ч", "4 дн", "2 мес", "1,5 г". */
export function short(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < HOUR) return `${Math.max(1, Math.round(s / MINUTE))} мин`;
  if (s < DAY) return `${Math.round(s / HOUR)} ч`;
  if (s < 30 * DAY) return `${Math.round(s / DAY)} дн`;
  if (s < 365 * DAY) return `${Math.round(s / (30 * DAY))} мес`;
  return `${String(Math.round((s / (365 * DAY)) * 10) / 10).replace(".", ",")} г`;
}
