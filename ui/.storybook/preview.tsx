import type { Preview } from "@storybook/react-vite";
import "../src/design-system/tokens.css";

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "Тема",
      toolbar: {
        title: "Тема",
        items: [
          { value: "light", title: "Светлая" },
          { value: "dark", title: "Тёмная" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "light" },
  decorators: [
    (Story, context) => {
      document.documentElement.dataset.theme = context.globals.theme as string;
      return <Story />;
    },
  ],
  parameters: { layout: "fullscreen" },
};

export default preview;
