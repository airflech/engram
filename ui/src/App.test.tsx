import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import type { Backend } from "./lib/backend";
import { createMemoryBackend } from "./lib/memoryBackend";
import { NOW, renderApp } from "./test/app";
import { expectAccessible } from "./test/axe";

const failing = (error: unknown): Backend => ({
  ...createMemoryBackend(),
  todaySummary: () => Promise.reject(error),
});

describe("App", () => {
  it("shows loading state first", () => {
    const backend = { ...createMemoryBackend(), todaySummary: () => new Promise<never>(() => {}) };
    render(<App backend={backend} now={NOW} />);
    expect(screen.getByRole("status")).toHaveTextContent("Открываем базу");
  });

  it("reports a database error with what to do", async () => {
    render(<App backend={failing(new Error("disk full"))} now={NOW} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "disk full. Перезапустите приложение.",
    );
  });

  it("reports a non-Error rejection", async () => {
    render(<App backend={failing("locked")} now={NOW} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("locked");
  });

  it("marks demo data", async () => {
    render(<App backend={createMemoryBackend()} demo now={NOW} />);
    expect(await screen.findByRole("note")).toHaveTextContent("изменения не сохраняются");
  });

  it("uses the real clock by default", async () => {
    render(<App backend={createMemoryBackend()} />);
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("guides a first launch to the first topic", async () => {
    const { user, container } = renderApp({ seed: {} });
    expect(
      await screen.findByRole("heading", { name: "Начните с материала, который нужно запомнить" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Пятница, 18 декабря")).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    await expectAccessible(container);

    await user.click(screen.getByRole("button", { name: "Создать тему" }));
    await user.click(screen.getByRole("button", { name: "Создать" }));
    expect(
      screen.getByText("Назовите пространство: курс, предмет или экзамен"),
    ).toBeInTheDocument();
    expect(screen.getByText("Назовите первую тему")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Пространство"), "Анатомия, 2 курс");
    await user.type(screen.getByLabelText("Тема"), "Кости черепа");
    await user.click(screen.getByRole("button", { name: "Создать" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Кости черепа" }),
    ).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Темы" });
    expect(within(nav).getByRole("button", { name: /^Кости черепа/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("can cancel the first topic", async () => {
    const { user } = renderApp({ seed: {} });
    await user.click(await screen.findByRole("button", { name: "Создать тему" }));
    await user.click(screen.getByRole("button", { name: "Отмена" }));
    expect(
      screen.getByRole("heading", { name: "Начните с материала, который нужно запомнить" }),
    ).toBeInTheDocument();
  });

  it("adds the first topic to an existing empty space", async () => {
    const { user } = renderApp({ seed: { spaces: [{ id: 1, name: "Химия" }] } });
    await user.click(await screen.findByRole("button", { name: "Создать тему" }));
    expect(screen.getByText("Пространство: Химия")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Тема"), "Кислоты");
    await user.click(screen.getByRole("button", { name: "Создать" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Кислоты" })).toBeInTheDocument();
  });

  it("shows why a first topic could not be created", async () => {
    const base = createMemoryBackend();
    const backend: Backend = { ...base, createDeck: () => Promise.reject(new Error("boom")) };
    render(<App backend={backend} now={NOW} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Создать тему" }));
    await user.type(screen.getByLabelText("Пространство"), "S");
    await user.type(screen.getByLabelText("Тема"), "T");
    await user.click(screen.getByRole("button", { name: "Создать" }));
    expect(await screen.findByText("Не удалось сохранить. Попробуйте ещё раз")).toBeInTheDocument();
  });

  it("shows today's work when topics exist", async () => {
    const { container } = renderApp();
    expect(
      await screen.findByRole("heading", { name: "На сегодня 7 упражнений, около 3 минут" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Начать повторение/ })).toBeEnabled();
    await expectAccessible(container);
  });
});
