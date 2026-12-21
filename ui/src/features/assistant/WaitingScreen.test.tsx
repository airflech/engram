import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sampleLibrary } from "../../fixtures/library";
import type { SeedWaiting } from "../../lib/memoryMcp";
import { createMemoryBackend, type MemorySeed } from "../../lib/memoryBackend";
import { NOW, renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";

const hormones: SeedWaiting = {
  id: 1,
  client: "Claude",
  createdAt: "2026-12-17T10:00:00Z",
  spaceId: 1,
  path: ["Биохимия", "Гормоны"],
  exercises: [
    { kind: "type_in", prompt: "Что снижает глюкозу?", answers: ["инсулин"], hint: "β-клетки" },
    { kind: "true_false", statement: "<img src=x onerror=alert(1)>", answer: false },
  ],
};
const topicOnly: SeedWaiting = { ...hormones, id: 2, path: ["Гистология"], exercises: [] };
const seed = (...waiting: SeedWaiting[]): MemorySeed => ({ ...sampleLibrary, waiting });

const addition = (name: string) => within(screen.getByRole("region", { name }));
const HORMONES = "Медуниверситет, 2 курс › Биохимия › Гормоны";

describe("Waiting for the learner", () => {
  it("is announced, and counted nowhere else", async () => {
    const plain = await createMemoryBackend(sampleLibrary, { now: NOW }).todaySummary();
    const { user, backend, container } = renderApp({ seed: seed(hormones) });
    const summary = await backend.todaySummary();
    expect({ ...summary, waiting: null }).toEqual({ ...plain, waiting: null });
    expect(summary.waiting).toEqual({ exercises: 2, batches: 1 });
    const notice = await screen.findByRole("region", { name: "Ждут проверки" });
    expect(notice).toHaveTextContent("предлагает 2 упражнения");
    await expectAccessible(container);
    await user.click(within(notice).getByRole("button", { name: "Посмотреть" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ждут проверки" })).toBeVisible();
  });

  it("shows nothing about it when nothing waits", async () => {
    renderApp();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("Ждут проверки")).not.toBeInTheDocument();
  });

  it("shows questions with answers and adds only what is ticked", async () => {
    const { user, backend, container } = renderApp({
      seed: seed(hormones),
      route: { name: "waiting" },
    });
    await screen.findByRole("region", { name: HORMONES });
    const batch = addition(HORMONES);
    expect(batch.getByText(/Claude.*Появится новая тема: «Гормоны»/)).toBeInTheDocument();
    expect(batch.getByText("инсулин")).toBeInTheDocument();
    expect(batch.getByText("β-клетки")).toBeInTheDocument();
    // Markup in a program's text stays text.
    expect(container.querySelector("img[src=x]")).toBeNull();
    await expectAccessible(container);

    await user.click(batch.getByRole("checkbox", { name: "2. Верно или нет" }));
    await user.click(batch.getByRole("button", { name: "Добавить 1 упражнение" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Добавлено 1 упражнение");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    const sidebar = within(screen.getByRole("navigation", { name: "Темы" }));
    await user.click(await sidebar.findByRole("button", { name: /^Гормоны/ }));
    expect(await screen.findByText("Что снижает глюкозу?")).toBeInTheDocument();
    expect(sidebar.queryByText("Ждут проверки")).not.toBeInTheDocument();
    // It is an addition like any other now.
    expect((await backend.mcpBatches())[0]).toMatchObject({ id: 1, exercises: 1, topics: 1 });
  });

  it("does not add nothing", async () => {
    const { user } = renderApp({ seed: seed(hormones), route: { name: "waiting" } });
    await screen.findByRole("region", { name: HORMONES });
    const batch = addition(HORMONES);
    for (const box of batch.getAllByRole("checkbox")) await user.click(box);
    expect(batch.getByRole("button", { name: "Добавить 0 упражнений" })).toBeDisabled();
  });

  it("throws an addition away after asking, and creates a bare topic", async () => {
    const { user, backend } = renderApp({
      seed: seed(hormones, topicOnly),
      route: { name: "waiting" },
    });
    await screen.findByRole("region", { name: HORMONES });
    await user.click(addition(HORMONES).getByRole("button", { name: "Не добавлять" }));
    const dialog = within(screen.getByRole("dialog", { name: "Удалить это предложение?" }));
    await user.click(dialog.getByRole("button", { name: "Удалить" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Предложение удалено");
    expect(screen.queryByRole("region", { name: HORMONES })).not.toBeInTheDocument();
    expect(await backend.mcpBatches()).toEqual([]);

    await user.click(await screen.findByRole("button", { name: "Создать тему" }));
    expect(await screen.findByText("Сейчас ничего не ждёт проверки.")).toBeInTheDocument();
    const sidebar = within(screen.getByRole("navigation", { name: "Темы" }));
    expect(await sidebar.findByText("Гистология")).toBeInTheDocument();
  });

  it("says so when an addition is already gone", async () => {
    const backend = createMemoryBackend(seed(hormones), { now: NOW });
    const { user } = renderApp({ backend, route: { name: "waiting" } });
    await screen.findByRole("region", { name: HORMONES });
    await backend.discardMcpBatch(1);
    await user.click(addition(HORMONES).getByRole("button", { name: /Добавить/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Список обновлён");
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: HORMONES })).not.toBeInTheDocument(),
    );
  });

  it("is in the command palette", async () => {
    const { user } = renderApp({ seed: seed(hormones) });
    await screen.findByRole("heading", { level: 1 });
    await user.keyboard("{Meta>}k{/Meta}");
    await user.keyboard("ждут{Enter}");
    expect(await screen.findByRole("region", { name: HORMONES })).toBeInTheDocument();
  });
});
