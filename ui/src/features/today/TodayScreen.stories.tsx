import type { Meta, StoryObj } from "@storybook/react-vite";
import { App } from "../../App";
import { backlog } from "../../fixtures/backlog";
import { sampleLibrary } from "../../fixtures/library";
import { sampleToday } from "../../fixtures/today";
import { createMemoryBackend, type MemorySeed } from "../../lib/memoryBackend";
import { TodayScreen } from "./TodayScreen";

const meta: Meta = { title: "Экраны/Сегодня", parameters: { layout: "fullscreen" } };
export default meta;

type Story = StoryObj;
const now = () => new Date(2026, 11, 18, 9);

export const WithWork: Story = {
  name: "Есть что повторить",
  render: () => <TodayScreen today={sampleToday} onStart={() => {}} onMistakes={() => {}} />,
};

export const AllDone: Story = {
  name: "Всё повторено",
  render: () => <TodayScreen today={{ ...sampleToday, dueCount: 0, fading: [] }} />,
};

export const FirstLaunch: Story = {
  name: "Первый запуск",
  render: () => <App backend={createMemoryBackend()} now={now} />,
};

export const Library: Story = {
  name: "Приложение на демо-данных",
  render: () => <App backend={createMemoryBackend(sampleLibrary)} now={now} />,
};

export const AfterBreak: Story = {
  name: "После перерыва",
  render: () => <App backend={createMemoryBackend(backlog(now(), 400), { now })} now={now} />,
};

export const Session: Story = {
  name: "Повторение",
  render: () => (
    <App
      backend={createMemoryBackend(sampleLibrary, { now })}
      now={now}
      initialRoute={{ name: "session" }}
    />
  ),
};

const structured: MemorySeed = {
  spaces: [{ id: 1, name: "Школа" }],
  decks: [{ id: 10, spaceId: 1, parentId: null, name: "Химия", position: 0 }],
  exercises: [
    {
      id: 100,
      deckId: 10,
      exercise: {
        kind: "ordering",
        prompt: "Металлы по убыванию активности",
        items: ["Калий", "Натрий", "Магний", "Цинк", "Медь"],
      },
      tags: [],
    },
    {
      id: 101,
      deckId: 10,
      exercise: {
        kind: "matching",
        prompt: "Металл и цвет пламени",
        pairs: [
          { left: "Натрий", right: "жёлтый" },
          { left: "Калий", right: "фиолетовый" },
          { left: "Литий", right: "малиновый" },
          { left: "Медь", right: "зелёный" },
        ],
      },
      tags: [],
    },
    {
      id: 102,
      deckId: 10,
      exercise: {
        kind: "categorize",
        prompt: "Щелочные или переходные?",
        categories: [
          { name: "Щелочные", items: ["Натрий", "Калий"] },
          { name: "Переходные", items: ["Железо", "Медь", "Цинк"] },
        ],
        explanation: "Щелочные металлы — первая группа таблицы.",
      },
      tags: [],
    },
  ],
};

export const Structured: Story = {
  name: "Повторение: порядок, пары, группы",
  render: () => (
    <App
      backend={createMemoryBackend(structured, { now })}
      now={now}
      initialRoute={{ name: "session" }}
    />
  ),
};
