import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sampleLibrary } from "../../fixtures/library";
import type { Backend } from "../../lib/backend";
import { createMemoryBackend, type MemorySeed } from "../../lib/memoryBackend";
import { renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";

describe("DeckScreen", () => {
  it("shows where the topic is and what it holds", async () => {
    const { user, container } = renderApp({ route: { name: "deck", deckId: 21 } });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" }),
    ).toBeInTheDocument();
    const crumbs = screen.getByRole("navigation", { name: "Где эта тема" });
    expect(crumbs).toHaveTextContent("Медуниверситет, 2 курс › Биохимия");
    expect(screen.getByText("4 упражнения")).toBeInTheDocument();
    expect(screen.getByText("на сегодня 4")).toBeInTheDocument();
    const rows = await screen.findAllByRole("button", {
      name: /Пропуски|Ввод ответа|Порядок|Карточка/,
    });
    expect(rows).toHaveLength(4);
    expect(
      screen.getByText("Цикл Кребса идёт в ____ и даёт ____ молекулы NADH за оборот."),
    ).toBeInTheDocument();
    await expectAccessible(container);

    await user.click(within(crumbs).getByRole("button", { name: "Биохимия" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Биохимия" })).toBeInTheDocument();
    expect(screen.getByText("В теме пока нет упражнений.", { exact: false })).toBeInTheDocument();
    const subtopics = screen.getByRole("region", { name: "Подтемы" });
    await user.click(within(subtopics).getByRole("button", { name: /^Цикл Кребса/ }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" }),
    ).toBeInTheDocument();
  });

  it("filters by text and tag", async () => {
    const { user } = renderApp({ route: { name: "deck", deckId: 21 } });
    await screen.findByText("Расставьте метаболиты цикла по порядку");
    await user.click(screen.getByRole("button", { name: "#формулы" }));
    expect(screen.getByRole("button", { name: "#формулы" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getAllByRole("listitem").filter((li) => li.textContent?.includes("Карточка")),
    ).toHaveLength(1);
    expect(screen.queryByText("Расставьте метаболиты цикла по порядку")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "#формулы" }));

    await user.type(screen.getByLabelText("Найти в теме"), "сукцинил");
    expect(screen.getByText("Расставьте метаболиты цикла по порядку")).toBeInTheDocument();
    expect(screen.queryByText(/Какой фермент/)).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Найти в теме"));
    await user.type(screen.getByLabelText("Найти в теме"), "ферменты");
    expect(screen.getByText(/Какой фермент/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Найти в теме"), "zzz");
    expect(
      screen.getByText("Ничего не нашлось. Измените запрос или снимите тег."),
    ).toBeInTheDocument();
  });

  it("searches the material, not how it is stored", async () => {
    const { user } = renderApp({
      seed: {
        spaces: [{ id: 1, name: "S" }],
        decks: [{ id: 1, spaceId: 1, parentId: null, name: "Слова", position: 0 }],
        exercises: [
          {
            id: 1,
            deckId: 1,
            exercise: {
              kind: "flashcard",
              front: "передний",
              back: "a true friend\nдруг",
              reversible: false,
            },
            tags: [],
          },
          {
            id: 2,
            deckId: 1,
            exercise: { kind: "true_false", statement: 'Он сказал "да"', answer: true },
            tags: [],
          },
        ],
      } satisfies MemorySeed,
      route: { name: "deck", deckId: 1 },
    });
    const search = await screen.findByLabelText("Найти в теме");
    const rows = () => screen.queryAllByRole("button", { name: /передний|сказал/ }).length;
    await user.type(search, "front");
    expect(rows()).toBe(0);
    await user.clear(search);
    await user.type(search, "true");
    expect(rows()).toBe(1);
    await user.clear(search);
    await user.type(search, '"да"');
    expect(rows()).toBe(1);
  });

  it("opens the editor for an exercise, for a new one, and by the N key", async () => {
    const { user } = renderApp({ route: { name: "deck", deckId: 21 } });
    await user.click(await screen.findByText("Расставьте метаболиты цикла по порядку"));
    expect(await screen.findByRole("heading", { level: 1, name: "Порядок" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "← Цикл Кребса" }));
    await user.click(await screen.findByRole("button", { name: /Добавить упражнение/ }));
    expect(screen.getByRole("heading", { level: 1, name: "Новое упражнение" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Отмена" }));
    await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" });
    await user.keyboard("n");
    expect(screen.getByRole("heading", { level: 1, name: "Новое упражнение" })).toBeInTheDocument();
  });

  it("says when the topic is gone", async () => {
    const { user } = renderApp({ route: { name: "deck", deckId: 999 } });
    expect(await screen.findByRole("heading", { name: "Темы больше нет" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "К сегодняшним повторениям" }));
    expect(screen.getByRole("heading", { name: /^На сегодня/ })).toBeInTheDocument();
  });

  it("reports exercises that failed to load", async () => {
    const backend: Backend = {
      ...createMemoryBackend(sampleLibrary),
      listExercises: () => Promise.reject(new Error("x")),
    };
    renderApp({ backend, route: { name: "deck", deckId: 21 } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось загрузить упражнения");
  });
});
