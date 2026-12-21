/**
 * The day's portion for the in-memory backend: a loose mirror of
 * `engram-service::portion`, enough for demos and tests.
 */
import type { PortionChoice } from "./bindings";

export const PORTIONS = [10, 20, 40, 60] as const;
const SECONDS_EACH = 25;
const HORIZON_DAYS = 60;
const DAY = 86_400_000;

/** Exercises that fit into this many minutes. */
export const fits = (minutes: number) => Math.max(1, Math.floor((minutes * 60) / SECONDS_EACH));
export const minutesFor = (exercises: number) => Math.ceil((exercises * SECONDS_EACH) / 60);

/** A memory: when it was last recalled and how many days it holds. */
export interface Held {
  at: number;
  days: number;
}

/** The forgetting curve of FSRS: 90% when as much time has passed as the memory holds. */
export const recallAt = ({ at, days }: Held, now: number) =>
  (1 + ((19 / 81) * Math.max(0, now - at)) / Math.max(1, days * DAY)) ** -0.5;

/** Days until everything due fits into `full` exercises a day; null when two months are not enough. */
export function daysToCatchUp(
  memories: readonly Held[],
  full: number,
  done: number,
  now: number,
): number | null {
  const all = [...memories];
  let seed = 1;
  // Always the same draws, so the answer does not change between looks.
  const draw = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  for (let day = 0; day <= HORIZON_DAYS; day++) {
    const at = now + day * DAY;
    const room = day === 0 ? Math.max(0, full - done) : full;
    const due = all
      .map((m, i) => ({ m, i, recall: recallAt(m, at) }))
      .filter((x) => x.m.at + x.m.days * DAY <= at)
      .sort((a, b) => b.recall - a.recall);
    if (due.length <= room) return day;
    for (const { m, i, recall } of due.slice(0, room))
      all[i] = { at, days: draw() < recall ? m.days * 2.5 : 1 };
  }
  return null;
}

export const choicesFor = (
  behind: boolean,
  memories: readonly Held[],
  done: number,
  now: number,
): PortionChoice[] =>
  PORTIONS.map((minutes) => ({
    minutes,
    days: behind ? daysToCatchUp(memories, fits(minutes), done, now) : null,
  }));
