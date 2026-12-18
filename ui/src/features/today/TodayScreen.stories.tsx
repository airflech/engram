import type { Meta, StoryObj } from "@storybook/react-vite";
import { App } from "../../App";
import { sampleLibrary } from "../../fixtures/library";
import { sampleToday } from "../../fixtures/today";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { TodayScreen } from "./TodayScreen";

const meta: Meta = { title: "Экраны/Сегодня", parameters: { layout: "fullscreen" } };
export default meta;

type Story = StoryObj;
const now = () => new Date(2026, 11, 18, 9);

export const WithWork: Story = {
  name: "Есть что повторить",
  render: () => <TodayScreen today={sampleToday} onStart={() => {}} />,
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
