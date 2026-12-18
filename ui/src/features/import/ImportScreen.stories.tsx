import type { Meta, StoryObj } from "@storybook/react-vite";
import { App } from "../../App";
import { sampleLibrary } from "../../fixtures/library";
import { createMemoryBackend } from "../../lib/memoryBackend";

const now = () => new Date(2026, 11, 18, 9);

const meta = {
  title: "Screens/Импорт",
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Choose: Story = {
  name: "Выбор источника",
  render: () => (
    <App
      backend={createMemoryBackend(sampleLibrary, { now })}
      now={now}
      initialRoute={{ name: "import" }}
    />
  ),
};
