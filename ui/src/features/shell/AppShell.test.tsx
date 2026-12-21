import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp } from "../../test/app";

describe("AppShell", () => {
  it("unfolds the topics in a narrow window and folds them on the next page", async () => {
    const { user } = renderApp();
    const toggle = await screen.findByRole("button", { name: "Темы и разделы" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "Статистика" }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("opens the palette and a new exercise from a Russian keyboard", async () => {
    renderApp({ route: { name: "deck", deckId: 21 } });
    await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" });
    fireEvent.keyDown(window, { key: "л", code: "KeyK", ctrlKey: true });
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "л", code: "KeyK", ctrlKey: true });
    fireEvent.keyDown(window, { key: "т", code: "KeyN" });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Новое упражнение" }),
    ).toBeInTheDocument();
  });
});
