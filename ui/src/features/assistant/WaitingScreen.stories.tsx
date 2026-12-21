import type { Meta, StoryObj } from "@storybook/react-vite";
import { App } from "../../App";
import type { Route } from "../../app/navigation";
import { demoLibrary } from "../../fixtures/demo";
import { createMemoryBackend } from "../../lib/memoryBackend";

const now = () => new Date(2026, 11, 18, 9);

const meta = {
  title: "Screens/ИИ-программы",
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function Screen({ route }: { route: Route }) {
  const backend = createMemoryBackend(demoLibrary("ru", now()), { now });
  void backend.setMcpAccess({ enabled: true, reviewFirst: true, topics: [10] });
  return <App backend={backend} now={now} initialRoute={route} />;
}

export const Waiting: Story = {
  name: "Ждут проверки",
  render: () => <Screen route={{ name: "waiting" }} />,
};

export const Connected: Story = {
  name: "Настройки с открытым доступом",
  render: () => <Screen route={{ name: "settings" }} />,
};
