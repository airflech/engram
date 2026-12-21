import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Backend } from "../../lib/backend";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { sampleLibrary } from "../../fixtures/library";
import { renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";

const nav = () => screen.getByRole("navigation", { name: "Темы" });
const topic = (name: string) =>
  within(nav()).getByRole("button", { name: new RegExp(`^${name}:`) });
const menuOf = (label: string) => within(nav()).getByRole("button", { name: label });

describe("Sidebar", () => {
  it("lists spaces and nested topics, opens a topic", async () => {
    const { user, container } = renderApp();
    await screen.findByRole("heading", { name: "Медуниверситет, 2 курс" });
    expect(topic("Кости черепа").closest("li")).toHaveAttribute("data-nested");
    expect(topic("Цикл Кребса")).toHaveAccessibleName("Цикл Кребса: новая, на сегодня 4");
    await user.click(topic("Цикл Кребса"));
    expect(topic("Цикл Кребса")).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { level: 1, name: "Цикл Кребса" })).toBeInTheDocument();
    await user.click(within(nav()).getByRole("button", { name: "Сегодня" }));
    expect(within(nav()).getByRole("button", { name: "Сегодня" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByText("Чем больше точек в отпечатке темы, тем больше в ней забылось."),
    ).toBeInTheDocument();
    await expectAccessible(container);
  });

  it("creates a space and goes straight on to its first topic", async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole("button", { name: "Новое пространство" }));
    await user.type(screen.getByLabelText("Название нового пространства"), "История{Enter}");
    expect(await screen.findByRole("heading", { name: "История" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Название новой темы"), "Реформы Петра{Enter}");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Реформы Петра" }),
    ).toBeInTheDocument();
  });

  it("explains a duplicate name and keeps editing", async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole("button", { name: "Новое пространство" }));
    await user.type(screen.getByLabelText("Название нового пространства"), "английский b2{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Пространство с таким названием уже есть",
    );
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText("Название нового пространства")).not.toBeInTheDocument();
  });

  it("adds a subtopic from the topic menu, with keyboard navigation", async () => {
    const { user } = renderApp();
    await screen.findByRole("heading", { name: "Медуниверситет, 2 курс" });
    await user.click(menuOf("Действия с темой «Биохимия»"));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem")[0]).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(within(menu).getByRole("menuitem", { name: "Удалить…" })).toHaveFocus();
    await user.keyboard("{Home}");
    await user.keyboard("{Enter}");
    await user.type(screen.getByLabelText("Название новой подтемы"), "Гликолиз{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Гликолиз" })).toBeInTheDocument();
    expect(topic("Гликолиз").closest("li")).toHaveAttribute("data-nested");
  });

  it("closes a menu with Escape, returning focus", async () => {
    const { user } = renderApp();
    await screen.findByRole("heading", { name: "Медуниверситет, 2 курс" });
    const trigger = menuOf("Действия с темой «Анатомия»");
    await user.click(trigger);
    await user.keyboard("{ArrowDown}{End}{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    await user.click(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("renames a topic and a space in place", async () => {
    const { user } = renderApp();
    await screen.findByRole("heading", { name: "Медуниверситет, 2 курс" });
    await user.click(menuOf("Действия с темой «Анатомия»"));
    await user.click(screen.getByRole("menuitem", { name: "Переименовать" }));
    const field = screen.getByLabelText("Новое название темы «Анатомия»");
    expect(field).toHaveValue("Анатомия");
    await user.clear(field);
    await user.type(field, "Анатомия человека{Enter}");
    expect(
      await within(nav()).findByRole("button", { name: /^Анатомия человека:/ }),
    ).toBeInTheDocument();

    await user.click(menuOf("Действия с пространством «Английский B2»"));
    await user.click(screen.getByRole("menuitem", { name: "Переименовать" }));
    const spaceField = screen.getByLabelText("Новое название пространства «Английский B2»");
    await user.clear(spaceField);
    await user.type(spaceField, "English{Enter}");
    expect(await screen.findByRole("heading", { name: "English" })).toBeInTheDocument();
  });

  it("deletes a topic after confirming what goes with it", async () => {
    const { user } = renderApp({ route: { name: "deck", deckId: 21 } });
    await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" });
    await user.click(menuOf("Действия с темой «Биохимия»"));
    await user.click(screen.getByRole("menuitem", { name: "Удалить…" }));
    const dialog = screen.getByRole("dialog", { name: "Удалить тему «Биохимия»?" });
    expect(dialog).toHaveTextContent(
      "Вместе с ней удалятся 1 подтема и 4 упражнения с историей повторений. Это нельзя отменить.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Отмена" }));
    expect(topic("Биохимия")).toBeInTheDocument();

    await user.click(menuOf("Действия с темой «Биохимия»"));
    await user.click(screen.getByRole("menuitem", { name: "Удалить…" }));
    await user.click(screen.getByRole("button", { name: "Удалить тему" }));
    expect(await screen.findByRole("heading", { name: /^На сегодня/ })).toBeInTheDocument();
    expect(within(nav()).queryByRole("button", { name: /^Биохимия:/ })).not.toBeInTheDocument();
  });

  it("describes empty topics and spaces before deleting", async () => {
    const { user } = renderApp();
    await screen.findByRole("heading", { name: "Медуниверситет, 2 курс" });
    await user.click(menuOf("Действия с темой «Кости черепа»"));
    await user.click(screen.getByRole("menuitem", { name: "Удалить…" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Тема пустая.");
    await user.keyboard("{Escape}");

    await user.click(menuOf("Действия с пространством «Английский B2»"));
    await user.click(screen.getByRole("menuitem", { name: "Удалить…" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Вместе с ним удалятся 1 тема и 1 упражнение с историей повторений.",
    );
    await user.click(screen.getByRole("button", { name: "Удалить пространство" }));
    expect(await screen.findByText("Медуниверситет, 2 курс")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Английский B2" })).not.toBeInTheDocument();
  });

  it("deletes the space of the open topic and goes to Today", async () => {
    const { user } = renderApp({ route: { name: "deck", deckId: 40 } });
    await screen.findByRole("heading", { level: 1, name: "Условные предложения" });
    await user.click(menuOf("Действия с пространством «Английский B2»"));
    await user.click(screen.getByRole("menuitem", { name: "Удалить…" }));
    await user.click(screen.getByRole("button", { name: "Удалить пространство" }));
    expect(await screen.findByRole("heading", { name: /^На сегодня/ })).toBeInTheDocument();
  });

  it("offers the first topic for an empty space", async () => {
    const { user } = renderApp({
      seed: { spaces: [{ id: 1, name: "Пусто" }], decks: [], exercises: [] },
    });
    await user.click(await screen.findByRole("button", { name: "Добавить первую тему" }));
    await user.type(screen.getByLabelText("Название новой темы"), "Первая{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Первая" })).toBeInTheDocument();
  });

  it("adds a top-level topic from the space menu", async () => {
    const { user } = renderApp();
    await screen.findByRole("heading", { name: "Английский B2" });
    await user.click(menuOf("Действия с пространством «Английский B2»"));
    await user.click(screen.getByRole("menuitem", { name: "Добавить тему" }));
    await user.type(screen.getByLabelText("Название новой темы"), "Модальные глаголы{Enter}");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Модальные глаголы" }),
    ).toBeInTheDocument();
  });

  it("moves a topic, never inside itself", async () => {
    const { user } = renderApp();
    await screen.findByRole("heading", { name: "Медуниверситет, 2 курс" });
    await user.click(menuOf("Действия с темой «Анатомия»"));
    await user.click(screen.getByRole("menuitem", { name: "Переместить…" }));
    const dialog = screen.getByRole("dialog", { name: "Переместить «Анатомия»" });
    const options = within(dialog)
      .getAllByRole("radio")
      .map((r) => r.closest("label")?.textContent);
    expect(options).toEqual([
      "Верхний уровень пространства «Медуниверситет, 2 курс»",
      "Биохимия",
      "Цикл Кребса",
    ]);
    await user.click(within(dialog).getByLabelText("Биохимия"));
    await user.click(within(dialog).getByRole("button", { name: "Переместить" }));
    expect(await within(nav()).findByRole("button", { name: /^Анатомия:/ })).toBeInTheDocument();
    expect(topic("Анатомия").closest("li")).toHaveAttribute("data-nested");

    await user.click(menuOf("Действия с темой «Анатомия»"));
    await user.click(screen.getByRole("menuitem", { name: "Переместить…" }));
    await user.click(screen.getByRole("button", { name: "Переместить" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("reports a failed change and keeps the tree", async () => {
    const base = createMemoryBackend(sampleLibrary);
    const backend: Backend = { ...base, deleteDeck: () => Promise.reject(new Error("locked")) };
    const { user } = renderApp({ backend });
    await screen.findByRole("heading", { name: "Медуниверситет, 2 курс" });
    await user.click(menuOf("Действия с темой «Мышцы шеи»"));
    await user.click(screen.getByRole("menuitem", { name: "Удалить…" }));
    await user.click(screen.getByRole("button", { name: "Удалить тему" }));
    expect(
      await screen.findByText("Не удалось выполнить действие. Попробуйте ещё раз"),
    ).toBeInTheDocument();
    expect(topic("Мышцы шеи")).toBeInTheDocument();
  });
});
