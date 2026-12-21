/**
 * Statistics for the in-memory backend: a loose mirror of
 * `engram-service::stats`, enough for demos and tests.
 */
import type { Goal, Rating, Stats } from "./bindings";

export const ACTIVITY_DAYS = 26 * 7;
export const FORECAST_DAYS = 14;
const DAY = 86_400_000;

export interface LogEntry {
  exerciseId: number;
  at: Date;
  rating: Rating;
  durationMs: number;
}

/** Whole days from `dayStart` to `t`: 0 for that day, -1 for the one before. */
export const dayOf = (t: Date, dayStart: Date) =>
  // Rounded: with a clock change between them, midnights are not whole days apart.
  Math.round((new Date(t).setHours(0, 0, 0, 0) - dayStart.getTime()) / DAY);

/** The current streak and the longest one. One missed day a week is forgiven. */
export function streaks(activeDays: Iterable<number>): { current: number; longest: number } {
  const days = [...new Set(activeDays)].filter((d) => d <= 0).sort((a, b) => b - a);
  const runs: { earliest: number; length: number; forgiven?: number }[] = [];
  for (const d of days) {
    const last = runs.at(-1);
    if (last && last.earliest === d + 1) {
      last.earliest = d;
      last.length += 1;
    } else if (last?.earliest === d + 2 && (last.forgiven ?? Infinity) - (d + 1) >= 7) {
      last.earliest = d;
      last.length += 1;
      last.forgiven = d + 1;
    } else runs.push({ earliest: d, length: 1, ...(!last && d === -2 && { forgiven: -1 }) });
  }
  const current = days[0] !== undefined && days[0] >= -2 ? (runs[0]?.length ?? 0) : 0;
  return { current, longest: Math.max(0, ...runs.map((r) => r.length)) };
}

/** Exercises forgotten in the last week and not recalled on a later day. */
export function mistakes(log: readonly LogEntry[], dayStart: Date): number[] {
  const since = -6;
  const forgot = new Map<number, number>();
  const fixed = new Set<number>();
  for (const l of log) {
    const day = dayOf(l.at, dayStart);
    if (day < since) continue;
    if (l.rating === "again") {
      forgot.set(l.exerciseId, day);
      fixed.delete(l.exerciseId);
    } else if ((forgot.get(l.exerciseId) ?? Infinity) < day) fixed.add(l.exerciseId);
  }
  return [...forgot.keys()].filter((id) => !fixed.has(id)).sort((a, b) => a - b);
}

export function goalOf(log: readonly LogEntry[], dayStart: Date, daily: number): Goal {
  return {
    daily,
    done: log.filter((l) => l.at >= dayStart).length,
    streak: streaks(log.map((l) => dayOf(l.at, dayStart))).current,
  };
}

export function statsOf({
  log,
  dayStart,
  daily,
  newCount,
  dueAt,
}: {
  log: readonly LogEntry[];
  dayStart: Date;
  daily: number;
  newCount: number;
  /** Next review of each reviewed exercise. */
  dueAt: readonly Date[];
}): Stats {
  const first = -(ACTIVITY_DAYS - 1);
  const activity = Array.from({ length: ACTIVITY_DAYS }, () => 0);
  let ms = 0;
  let reviews = 0;
  for (const l of log) {
    const i = dayOf(l.at, dayStart) - first;
    if (i >= 0 && i < ACTIVITY_DAYS) {
      activity[i] = (activity[i] ?? 0) + 1;
      ms += l.durationMs;
      reviews += 1;
    }
  }
  const seen = new Set<number>();
  const measured: LogEntry[] = [];
  for (const l of log) {
    if (seen.has(l.exerciseId) && dayOf(l.at, dayStart) > -30) measured.push(l);
    seen.add(l.exerciseId);
  }
  const forecast = Array.from({ length: FORECAST_DAYS }, () => 0);
  for (const d of dueAt) {
    const i = Math.max(0, dayOf(d, dayStart));
    if (i < FORECAST_DAYS) forecast[i] = (forecast[i] ?? 0) + 1;
  }
  const lastRating = new Map<number, Rating>();
  for (const l of log) lastRating.set(l.exerciseId, l.rating);
  const learning = [...lastRating.values()].filter((r) => r === "again").length;
  const { longest } = streaks(log.map((l) => dayOf(l.at, dayStart)));
  return {
    activity,
    goal: goalOf(log, dayStart, daily),
    longestStreak: longest,
    reviews,
    minutes: Math.ceil(ms / 60_000),
    recall: measured.length
      ? measured.filter((l) => l.rating !== "again").length / measured.length
      : null,
    forecast,
    maturity: { new: newCount, learning, young: lastRating.size - learning, mature: 0 },
    mistakes: mistakes(log, dayStart).length,
  };
}
