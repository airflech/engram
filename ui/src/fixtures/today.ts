import type { TodaySummary } from "../features/today/model";

/** Sample data for Storybook and tests. Not shown in the app. */
export const sampleToday: TodaySummary = {
  date: new Date(2026, 11, 18),
  dueCount: 42,
  minutes: 18,
  goal: { daily: 30, done: 12, streak: 6 },
  mistakes: 3,
  fading: [
    {
      id: 100,
      prompt: "Какой фермент превращает изоцитрат в α-кетоглутарат?",
      path: ["Биохимия", "Цикл Кребса"],
      retention: 0.22,
      overdueDays: 1,
    },
    {
      id: 101,
      prompt: "If I ___ (know) about the meeting, I would have come.",
      path: ["Английский", "Условные предложения"],
      retention: 0.35,
      overdueDays: 0,
    },
    {
      id: 102,
      prompt: "Musculus sternocleidomastoideus: точки прикрепления",
      path: ["Анатомия", "Мышцы шеи"],
      retention: 0.48,
      overdueDays: 0,
    },
  ],
};
