import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Route } from "../../app/navigation";
import { renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";

describe("Accessibility", () => {
  const pages: [string, Route, RegExp][] = [
    ["Today", { name: "today" }, /На сегодня/],
    ["a topic", { name: "deck", deckId: 10 }, /Анатомия/],
    ["the editor", { name: "new-exercise", deckId: 11 }, /Новое упражнение/],
    ["import", { name: "import" }, /Импорт/],
    ["statistics", { name: "stats" }, /За полгода|история/],
    ["settings", { name: "settings" }, /Настройки/],
  ];

  it.each(pages)("%s passes axe", async (_, route, title) => {
    const { container } = renderApp({ route });
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    await expectAccessible(container);
  });

  it("offers a skip link to the content first", async () => {
    const { user } = renderApp();
    await screen.findByRole("heading", { level: 1 });
    await user.tab();
    const skip = screen.getByRole("link", { name: "К содержимому" });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute("href", "#main");
    expect(document.getElementById("main")).toBe(screen.getByRole("main"));
  });

  it("moves focus to the new page's headline", async () => {
    const { user } = renderApp();
    await screen.findByRole("heading", { level: 1, name: /На сегодня/ });
    await user.click(screen.getByRole("button", { name: "Статистика" }));
    const heading = await screen.findByRole("heading", { level: 1, name: /За полгода|история/ });
    await waitFor(() => expect(heading).toHaveFocus());
  });
});
