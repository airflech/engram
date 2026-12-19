import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";
import { search, type Command } from "./commands";

const cmd = (title: string, hint?: string): Command => ({
  id: title,
  title,
  ...(hint && { hint }),
  run: () => {},
});

describe("search", () => {
  const all = [cmd("Статистика"), cmd("Кости черепа", "Мед › Анатомия"), cmd("Мышцы шеи", "Мед")];
  it("matches every word in the title or the path, ignoring case and ё", () => {
    expect(search(all, "").map((c) => c.title)).toHaveLength(3);
    expect(search(all, "кости").map((c) => c.title)).toEqual(["Кости черепа"]);
    expect(search(all, "анатомия череп").map((c) => c.title)).toEqual(["Кости черепа"]);
    expect(search([cmd("Ёжики")], "ежи")).toHaveLength(1);
    expect(search(all, "нет такого")).toEqual([]);
  });

  it("puts titles that start with the query first", () => {
    const list = [cmd("Повторить всю тему «Мышцы шеи»"), cmd("Мышцы шеи")];
    expect(search(list, "мыш").map((c) => c.title)).toEqual([
      "Мышцы шеи",
      "Повторить всю тему «Мышцы шеи»",
    ]);
  });
});

describe("CommandPalette", () => {
  it("opens with Cmd+K, finds a topic and opens it from the keyboard", async () => {
    const { user, container } = renderApp();
    await screen.findByRole("button", { name: /Начать повторение/ });
    await user.keyboard("{Meta>}k{/Meta}");
    const palette = screen.getByRole("dialog", { name: "Палитра команд" });
    const input = within(palette).getByRole("combobox", { name: "Команда или тема" });
    expect(input).toHaveFocus();
    await expectAccessible(container);
    await user.type(input, "кости");
    const options = within(palette).getAllByRole("option");
    expect(options[0]).toHaveTextContent("Кости черепа");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Enter}");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Кости черепа" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Палитра команд" })).not.toBeInTheDocument();
  });

  it("moves with arrows, says when nothing is found and closes with Escape", async () => {
    const { user } = renderApp();
    await screen.findByRole("button", { name: /Начать повторение/ });
    await user.keyboard("{Control>}k{/Control}");
    const palette = screen.getByRole("dialog", { name: "Палитра команд" });
    await user.keyboard("{ArrowDown}");
    expect(within(palette).getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    const options = within(palette).getAllByRole("option");
    expect(options.at(-1)).toHaveAttribute("aria-selected", "true");
    await user.type(within(palette).getByRole("combobox"), "щщщ");
    expect(within(palette).getByRole("status")).toHaveTextContent("Ничего не нашлось");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Палитра команд" })).not.toBeInTheDocument();
  });

  it("runs commands such as statistics", async () => {
    const { user } = renderApp();
    await screen.findByRole("button", { name: /Начать повторение/ });
    await user.keyboard("{Meta>}k{/Meta}");
    await user.keyboard("стат{Enter}");
    expect(
      await screen.findByRole("heading", { level: 1, name: /За полгода|история/ }),
    ).toBeInTheDocument();
  });
});
