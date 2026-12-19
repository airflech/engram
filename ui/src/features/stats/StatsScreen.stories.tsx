import type { Meta, StoryObj } from "@storybook/react-vite";
import { sampleStats } from "../../fixtures/stats";
import { StatsScreen } from "./StatsScreen";

const meta: Meta = { title: "Экраны/Статистика", parameters: { layout: "padded" } };
export default meta;

type Story = StoryObj;
const today = new Date(2026, 11, 18, 9);

export const HalfAYear: Story = {
  name: "Полгода занятий",
  render: () => (
    <StatsScreen stats={sampleStats} today={today} onMistakes={() => {}} onGoal={async () => {}} />
  ),
};

export const Fresh: Story = {
  name: "Ещё ничего не повторено",
  render: () => (
    <StatsScreen
      stats={{
        ...sampleStats,
        activity: sampleStats.activity.map(() => 0),
        reviews: 0,
        minutes: 0,
        recall: null,
        longestStreak: 0,
        goal: { daily: 20, done: 0, streak: 0 },
        forecast: sampleStats.forecast.map(() => 0),
        maturity: { new: 24, learning: 0, young: 0, mature: 0 },
        mistakes: 0,
      }}
      today={today}
    />
  ),
};
