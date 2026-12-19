/**
 * The fading headline: a tiny model of how a memory decays and how each
 * review makes it last longer. Uses the FSRS forgetting curve, the same
 * one the app schedules with, on a scale of seconds instead of days.
 */

/** FSRS-4.5 curve: recall is 90% when elapsed time equals stability. */
const FACTOR = 19 / 81;
const DECAY = -0.5;

/** Probability of recall after `elapsed` seconds at stability `stability`. */
export function recall(elapsed: number, stability: number): number {
  if (elapsed <= 0) return 1;
  return (1 + (FACTOR * elapsed) / stability) ** DECAY;
}

export const FIRST_STABILITY = 3;
const MAX_STABILITY = 900;

/**
 * Stability after a review made when recall had dropped to `at`. As in FSRS,
 * a memory reviewed when nearly forgotten gains more than one reviewed fresh.
 */
export function strengthen(stability: number, at: number): number {
  const gain = 1.6 + 4 * (1 - Math.min(1, Math.max(0, at)));
  return Math.min(MAX_STABILITY, stability * gain);
}

export interface Memory {
  stability: number;
  /** When it was last reviewed, in ms since the epoch. */
  reviewedAt: number;
  /** Stabilities so far, oldest first: how long each trace held. */
  history: number[];
}

export const learn = (now: number): Memory => ({
  stability: FIRST_STABILITY,
  reviewedAt: now,
  history: [FIRST_STABILITY],
});

export const recallNow = (m: Memory, now: number) =>
  recall((now - m.reviewedAt) / 1000, m.stability);

export function review(m: Memory, now: number): Memory {
  const stability = strengthen(m.stability, recallNow(m, now));
  return { stability, reviewedAt: now, history: [...m.history, stability] };
}
