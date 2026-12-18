import type { MemorySeed } from "../lib/memoryBackend";

/** A small library for the browser preview, Storybook and tests. */
export const sampleLibrary: MemorySeed = {
  spaces: [
    { id: 1, name: "Медуниверситет, 2 курс" },
    { id: 2, name: "Английский B2" },
  ],
  decks: [
    { id: 10, spaceId: 1, parentId: null, name: "Анатомия", position: 0 },
    { id: 11, spaceId: 1, parentId: 10, name: "Кости черепа", position: 0 },
    { id: 12, spaceId: 1, parentId: 10, name: "Мышцы шеи", position: 1 },
    { id: 20, spaceId: 1, parentId: null, name: "Биохимия", position: 1 },
    { id: 21, spaceId: 1, parentId: 20, name: "Цикл Кребса", position: 0 },
    { id: 40, spaceId: 2, parentId: null, name: "Условные предложения", position: 0 },
  ],
  exercises: [
    {
      id: 100,
      deckId: 21,
      exercise: {
        kind: "type_in",
        prompt: "Какой фермент превращает изоцитрат в α-кетоглутарат?",
        answers: ["изоцитратдегидрогеназа"],
        explanation: "Реакция идёт с выделением CO₂ и восстановлением NAD⁺.",
      },
      tags: ["экзамен", "ферменты"],
    },
    {
      id: 101,
      deckId: 21,
      exercise: {
        kind: "cloze",
        text: "Цикл Кребса идёт в {{c1::матриксе митохондрий}} и даёт {{c2::3}} молекулы NADH за оборот.",
      },
      tags: ["экзамен"],
    },
    {
      id: 102,
      deckId: 21,
      exercise: {
        kind: "ordering",
        prompt: "Расставьте метаболиты цикла по порядку",
        items: ["Цитрат", "Изоцитрат", "α-кетоглутарат", "Сукцинил-КоА"],
      },
      tags: [],
    },
    {
      id: 103,
      deckId: 21,
      exercise: {
        kind: "flashcard",
        front: "Суммарное уравнение окисления ацетил-КоА",
        back: "$$\\text{Ацетил-КоА} + 3\\,NAD^+ + FAD + GDP + P_i \\to 2\\,CO_2 + 3\\,NADH + FADH_2 + GTP$$",
        reversible: false,
      },
      tags: ["формулы"],
    },
    {
      id: 110,
      deckId: 12,
      exercise: {
        kind: "multiple_choice",
        prompt: "Какие мышцы поднимают подъязычную кость?",
        options: [
          { text: "Двубрюшная", correct: true },
          { text: "Шилоподъязычная", correct: true },
          { text: "Грудиноподъязычная", correct: false },
        ],
      },
      tags: [],
    },
    {
      id: 120,
      deckId: 40,
      exercise: {
        kind: "cloze",
        text: "If I {{had known::know}} about the meeting, I would have come.",
      },
      tags: ["third conditional"],
    },
  ],
};
