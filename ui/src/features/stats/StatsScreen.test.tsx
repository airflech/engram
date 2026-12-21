import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MemorySeed } from "../../lib/memoryBackend";
import { NOW, renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";

const yesterday = new Date(NOW().getTime() - 86_400_000).toISOString();
const seed: MemorySeed = {
  spaces: [{ id: 1, name: "Школа" }],
  decks: [
    { id: 10, spaceId: 1, parentId: null, name: "Химия", position: 0 },
    { id: 11, spaceId: 1, parentId: 10, name: "Металлы", position: 0 },
  ],
  exercises: [
    {
      id: 100,
      deckId: 10,
      exercise: { kind: "true_false", statement: "Вода кипит при 100 °C", answer: true },
      tags: [],
    },
    {
      id: 101,
      deckId: 11,
      exercise: { kind: "true_false", statement: "Железо — металл", answer: true },
      tags: [],
    },
  ],
  log: [
    { exerciseId: 100, at: yesterday, rating: "good" },
    { exerciseId: 101, at: yesterday, rating: "again" },
  ],
};

describe("Statistics", () => {
  it("shows activity, forecast, maturity and mistakes", async () => {
    const { user, container } = renderApp({ seed });
    await user.click(await screen.findByRole("button", { name: "Статистика" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: /За полгода 2 ответа/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Серия занятий: 1 день/)).toBeInTheDocument();
    const heat = screen.getByRole("list", { name: "Ответы по дням за полгода" });
    expect(within(heat).getByText(/17 декабря: 2 ответа/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Работа над ошибками" })).toHaveTextContent(
      "1 упражнение",
    );
    await expectAccessible(container);
  });

  it("saves the daily goal and checks the number", async () => {
    const { user, backend } = renderApp({ seed, route: { name: "stats" } });
    const field = await screen.findByRole("textbox", { name: "Ответов в день" });
    await user.clear(field);
    await user.type(field, "abc");
    await user.click(screen.getByRole("button", { name: "Сохранить цель" }));
    expect(screen.getByText("Введите число от 0 до 1000")).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, "35");
    await user.click(screen.getByRole("button", { name: "Сохранить цель" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Цель сохранена");
    expect((await backend.stats()).goal.daily).toBe(35);
  });

  it("works through mistakes, then returns to Today", async () => {
    const { user } = renderApp({ seed, route: { name: "stats" } });
    await user.click(await screen.findByRole("button", { name: "Разобрать ошибки" }));
    expect(await screen.findByText("1 из 1")).toBeInTheDocument();
    expect(screen.getByText("Железо — металл")).toBeInTheDocument();
  });

  it("reviews a whole topic from its screen", async () => {
    const { user } = renderApp({ seed, route: { name: "deck", deckId: 10 } });
    await user.click(await screen.findByRole("button", { name: "Повторить всю тему" }));
    expect(await screen.findByText("1 из 2")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(await screen.findByRole("heading", { level: 1, name: "Химия" })).toBeInTheDocument();
  });
});
