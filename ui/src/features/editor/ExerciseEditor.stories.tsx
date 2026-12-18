import type { Meta, StoryObj } from "@storybook/react-vite";
import { App } from "../../App";
import { sampleLibrary } from "../../fixtures/library";
import { createMemoryBackend } from "../../lib/memoryBackend";

const meta: Meta = { title: "Экраны/Темы и редактор", parameters: { layout: "fullscreen" } };
export default meta;

type Story = StoryObj;
const now = () => new Date(2026, 11, 18, 9);

export const Deck: Story = {
  name: "Тема",
  render: () => (
    <App
      backend={createMemoryBackend(sampleLibrary)}
      now={now}
      initialRoute={{ name: "deck", deckId: 21 }}
    />
  ),
};

export const NewExercise: Story = {
  name: "Новое упражнение",
  render: () => (
    <App
      backend={createMemoryBackend(sampleLibrary)}
      now={now}
      initialRoute={{ name: "new-exercise", deckId: 21 }}
    />
  ),
};

export const EditFormula: Story = {
  name: "Карточка с формулой",
  render: () => (
    <App
      backend={createMemoryBackend(sampleLibrary)}
      now={now}
      initialRoute={{ name: "edit-exercise", deckId: 21, exerciseId: 103 }}
    />
  ),
};

export const EditDiagram: Story = {
  name: "Схема с подписями",
  render: () => (
    <App
      backend={createMemoryBackend(sampleLibrary)}
      now={now}
      initialRoute={{ name: "edit-exercise", deckId: 10, exerciseId: 130 }}
    />
  ),
};
