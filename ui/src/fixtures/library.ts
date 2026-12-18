import type { MemorySeed } from "../lib/memoryBackend";
import cell from "./cell.png";

/** The demo cell diagram, under its name in the store (the SHA-256 of the file). */
export const CELL = "66d528fc016b89d9db5d27a705216fe9357f605dc928e0700289845f63616e8e.png";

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
  media: { [CELL]: cell },
  exercises: [
    {
      id: 130,
      deckId: 10,
      exercise: {
        kind: "image_occlusion",
        image: CELL,
        regions: [
          { x: 0.344, y: 0.39, width: 0.077, height: 0.113, label: "ядрышко" },
          { x: 0.375, y: 0.538, width: 0.125, height: 0.077, label: "ядро" },
          { x: 0.675, y: 0.298, width: 0.15, height: 0.077, label: "митохондрия" },
          { x: 0.178, y: 0.658, width: 0.082, height: 0.127, label: "лизосома" },
          { x: 0.025, y: 0.442, width: 0.088, height: 0.115, label: "клеточная мембрана" },
        ],
        explanation: "Митохондрии вырабатывают АТФ, в ядрышке собираются рибосомы.",
      },
      tags: ["цитология"],
    },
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
