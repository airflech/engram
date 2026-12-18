import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button, Choice, Progress, TextField, TopicItem, Trace } from ".";

const meta: Meta = {
  title: "Дизайн-система/Компоненты",
  decorators: [
    (Story) => (
      <div style={{ padding: 48, display: "grid", gap: 40, maxWidth: 720 }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;

type Story = StoryObj;

export const Buttons: Story = {
  render: () => (
    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
      <Button shortcut="Enter">Начать повторение</Button>
      <Button variant="graphite">Дальше</Button>
      <Button variant="quiet">Завершить</Button>
      <Button disabled>Недоступно</Button>
    </div>
  ),
};

export const ConfidenceChoice: Story = {
  render: function Render() {
    const [value, setValue] = useState<string | null>("likely");
    return (
      <Choice
        label="Насколько уверены?"
        value={value}
        onChange={setValue}
        options={[
          { value: "guess", label: "Угадываю" },
          { value: "likely", label: "Скорее знаю" },
          { value: "sure", label: "Точно знаю" },
        ]}
      />
    );
  },
};

export const Fields: Story = {
  render: () => (
    <>
      <TextField
        label="Ваш ответ"
        hint="Enter — проверить"
        defaultValue="альфа-кетоглутарата"
        matter
      />
      <TextField label="Название темы" error="Введите название темы" />
    </>
  ),
};

export const ProgressBar: Story = {
  render: () => <Progress label="Сессия" value={16} max={42} />,
};

export const TracesByRetention: Story = {
  name: "Следы памяти",
  render: () => (
    <div style={{ display: "grid", gap: 16, width: 240 }}>
      {[1, 0.75, 0.5, 0.25, 0.05].map((r) => (
        <Trace key={r} retention={r} />
      ))}
    </div>
  ),
};

export const TopicFade: Story = {
  name: "Выцветание тем",
  render: () => (
    <ul style={{ width: 240, padding: 0, margin: 0, display: "grid", gap: 2 }}>
      {[
        ["Держится крепко", 0.95],
        ["Начинает бледнеть", 0.7],
        ["Бледнеет", 0.45],
        ["Почти забыто", 0.1],
      ].map(([name, r]) => (
        <TopicItem key={name} name={name as string} due={3} retention={r as number} />
      ))}
    </ul>
  ),
};
