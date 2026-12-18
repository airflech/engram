import type { TodaySummary } from "../features/today/model";

/** Sample data for Storybook and tests. Not shown in the app. */
export const sampleToday: TodaySummary = {
  date: new Date(2026, 11, 18),
  dueCount: 42,
  minutes: 18,
  spaces: [
    {
      id: 1,
      name: "Медуниверситет, 2 курс",
      topics: [
        {
          id: 10,
          name: "Анатомия",
          due: 4,
          retention: 0.92,
          children: [
            { id: 11, name: "Кости черепа", due: 1, retention: 0.95 },
            { id: 12, name: "Мышцы шеи", due: 12, retention: 0.55 },
          ],
        },
        {
          id: 20,
          name: "Биохимия",
          due: 19,
          retention: 0.3,
          children: [{ id: 21, name: "Цикл Кребса", due: 15, retention: 0.18 }],
        },
        { id: 30, name: "Латынь", due: 6, retention: 0.75 },
      ],
    },
    {
      id: 2,
      name: "Английский B2",
      topics: [
        { id: 40, name: "Фразовые глаголы", due: 8, retention: 0.85 },
        { id: 41, name: "Условные предложения", due: 5, retention: 0.4 },
      ],
    },
  ],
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
