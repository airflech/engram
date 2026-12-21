import { INKS } from "../design-system/ink";
import type { TodaySummary } from "../features/today/model";

/** Sample data for Storybook and tests. Not shown in the app. */
export const sampleToday: TodaySummary = {
  date: new Date(2026, 11, 18),
  dueCount: 42,
  minutes: 18,
  goal: { daily: 30, done: 12, streak: 6 },
  portion: {
    minutes: 20,
    choosable: true,
    waiting: 0,
    more: 0,
    moreMinutes: 0,
    behind: false,
    recall: 0.8,
    choices: [10, 20, 40, 60].map((minutes) => ({ minutes, days: null })),
  },
  mistakes: 3,
  waiting: { exercises: 0, batches: 0 },
  recall: 0.81,
  print: Array.from({ length: 42 }, (_, i) => ({
    ids: [100 + i],
    deckId: 10 + Math.floor(i / 9),
    topic: "Цикл Кребса",
    ink: INKS[Math.floor(i / 9)] ?? "blue",
    retention: i % 6 === 2 ? 0.3 : i > 38 ? null : 0.95,
  })),
  fading: [
    {
      id: 100,
      prompt: "Какой фермент превращает изоцитрат в α-кетоглутарат?",
      path: ["Биохимия", "Цикл Кребса"],
      retention: 0.22,
      ink: "green",
      overdueDays: 1,
    },
    {
      id: 101,
      prompt: "If I ___ (know) about the meeting, I would have come.",
      path: ["Английский", "Условные предложения"],
      retention: 0.35,
      ink: "blue",
      overdueDays: 0,
    },
    {
      id: 102,
      prompt: "Musculus sternocleidomastoideus: точки прикрепления",
      path: ["Анатомия", "Мышцы шеи"],
      retention: 0.48,
      ink: "violet",
      overdueDays: 0,
    },
  ],
};
