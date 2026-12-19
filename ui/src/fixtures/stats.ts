import type { Stats } from "../lib/bindings";

/** Half a year of plausible study: weekday habits, a holiday gap. */
const activity = Array.from({ length: 182 }, (_, i) => {
  if (i > 60 && i < 75) return 0;
  const weekday = (i + 4) % 7;
  const base = weekday >= 5 ? 6 : 22;
  return Math.max(0, Math.round(base + 14 * Math.sin(i * 1.7) + (i % 11 === 0 ? -30 : 0)));
});

/** Sample statistics for Storybook and tests. Not shown in the app. */
export const sampleStats: Stats = {
  activity,
  goal: { daily: 30, done: 12, streak: 6 },
  longestStreak: 41,
  reviews: activity.reduce((a, b) => a + b, 0),
  minutes: 1874,
  recall: 0.874,
  forecast: [42, 18, 25, 9, 31, 12, 4, 22, 15, 8, 19, 6, 11, 3],
  maturity: { new: 120, learning: 34, young: 210, mature: 486 },
  mistakes: 3,
};
