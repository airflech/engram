import type { Meta, StoryObj } from "@storybook/react-vite";
import { sampleToday } from "../../fixtures/today";
import { AppShell } from "../shell/AppShell";
import { TopicTree } from "../shell/TopicTree";
import { TodayEmpty, TodayScreen } from "./TodayScreen";

const meta: Meta = { title: "Экраны/Сегодня" };
export default meta;

type Story = StoryObj;

export const WithWork: Story = {
  name: "Есть что повторить",
  render: () => (
    <AppShell
      sidebar={<TopicTree spaces={sampleToday.spaces} currentId={12} onSelect={() => {}} />}
    >
      <TodayScreen today={sampleToday} onStart={() => {}} />
    </AppShell>
  ),
};

export const AllDone: Story = {
  name: "Всё повторено",
  render: () => (
    <AppShell sidebar={<TopicTree spaces={sampleToday.spaces} onSelect={() => {}} />}>
      <TodayScreen today={{ ...sampleToday, dueCount: 0, fading: [] }} onStart={() => {}} />
    </AppShell>
  ),
};

export const FirstLaunch: Story = {
  name: "Первый запуск",
  render: () => (
    <AppShell sidebar={<TopicTree spaces={[]} onSelect={() => {}} />}>
      <TodayEmpty date={sampleToday.date} onCreate={() => {}} onImport={() => {}} />
    </AppShell>
  ),
};
