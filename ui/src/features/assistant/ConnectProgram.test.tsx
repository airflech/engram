import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { sampleLibrary } from "../../fixtures/library";
import type { DeckId } from "../../lib/bindings";
import { createMemoryBackend, type MemorySeed } from "../../lib/memoryBackend";
import { NOW, renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";

const settings = async (seed: MemorySeed = sampleLibrary) => {
  const app = renderApp({ seed, route: { name: "settings" } });
  const section = await screen.findByRole("region", { name: "Подключить ИИ-программу" });
  return { ...app, section: within(section) };
};

const open = async (seed?: MemorySeed) => {
  const app = await settings(seed);
  await app.user.click(app.section.getByRole("checkbox", { name: "Разрешить доступ" }));
  await app.section.findByRole("group", { name: "Что доступно" });
  return app;
};

describe("Connecting an AI program", () => {
  it("is off at first and says what a program can do and where the text goes", async () => {
    const { section, backend, container } = await settings();
    expect(section.getByRole("checkbox", { name: "Разрешить доступ" })).not.toBeChecked();
    expect(section.getByText(/Удалять и менять ваши упражнения.*не могут/)).toBeInTheDocument();
    expect(section.getByText(/уходит в сервис её модели/)).toBeInTheDocument();
    expect(section.queryByText(/mcpServers/)).not.toBeInTheDocument();
    expect((await backend.mcpAccess()).enabled).toBe(false);
    await expectAccessible(container);
  });

  it("gives out the settings text and the command once access is on", async () => {
    const { section, backend, user, container } = await open();
    expect((await backend.mcpAccess()).enabled).toBe(true);
    const connection = await backend.mcpConnection();
    await user.click(section.getByRole("button", { name: "Скопировать настройку" }));
    expect(await section.findByRole("status")).toHaveTextContent("Скопировано");
    expect(await navigator.clipboard.readText()).toBe(connection.config);
    await user.click(section.getByRole("button", { name: "Скопировать команду" }));
    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toBe(connection.command),
    );
    await expectAccessible(container);
  });

  it("says so when the text cannot be copied", async () => {
    const { section, user } = await open();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    await user.click(section.getByRole("button", { name: "Скопировать настройку" }));
    expect(await section.findByRole("alert")).toHaveTextContent("Не удалось скопировать");
  });

  it("offers no command where there is none, and no text from a temporary place", async () => {
    const windows = await open({ ...sampleLibrary, connection: { command: null } });
    expect(windows.section.getByText(/mcpServers"/)).toBeInTheDocument();
    expect(windows.section.queryByText("Claude Code")).not.toBeInTheDocument();
    windows.unmount();
    const { section } = await open({ ...sampleLibrary, connection: { temporary: true } });
    expect(section.getByText(/запущен из временной папки/)).toBeInTheDocument();
    expect(section.queryByRole("button", { name: /Скопировать/ })).not.toBeInTheDocument();
  });

  it("limits a program to chosen topics with their subtopics", async () => {
    const { section, backend, user, container } = await open();
    const shared = async (topics: DeckId[] | null) =>
      waitFor(async () => expect((await backend.mcpAccess()).topics).toEqual(topics));
    const topic = (name: string) => section.getByRole("checkbox", { name });
    await user.click(section.getByRole("radio", { name: "Только выбранные темы" }));
    expect(await section.findByText(/Пока ничего не выбрано/)).toBeInTheDocument();
    await shared([]);

    await user.click(topic("Кости черепа"));
    await shared([11]);
    // The topic above takes over: what is below comes with it.
    await user.click(topic("Анатомия"));
    await shared([10]);
    expect(topic("Кости черепа")).toBeChecked();
    expect(topic("Кости черепа")).toBeDisabled();
    expect(topic("Биохимия")).not.toBeChecked();
    expect(section.getByText(/увидит и название пространства/)).toBeInTheDocument();
    await expectAccessible(container);

    // The choice survives a look at the other option.
    await user.click(section.getByRole("radio", { name: "Вся библиотека" }));
    await shared(null);
    await user.click(section.getByRole("radio", { name: "Только выбранные темы" }));
    await shared([10]);
    await user.click(topic("Анатомия"));
    await shared([]);
  });

  it("can have additions wait, and goes back if a setting is not saved", async () => {
    const { section, backend, user } = await open();
    const first = section.getByRole("checkbox", { name: "Сначала показывать мне, что добавляют" });
    await user.click(first);
    await waitFor(async () => expect((await backend.mcpAccess()).reviewFirst).toBe(true));
    vi.spyOn(backend, "setMcpAccess").mockRejectedValue(new Error("disk"));
    await user.click(section.getByRole("checkbox", { name: "Разрешить доступ" }));
    expect(await section.findByRole("alert")).toHaveTextContent("Не удалось сохранить");
    expect(section.getByRole("checkbox", { name: "Разрешить доступ" })).toBeChecked();
  });
});

/** Two additions: one with an answered exercise in it, one that made a topic. */
const added: MemorySeed = {
  ...sampleLibrary,
  decks: [
    ...(sampleLibrary.decks ?? []),
    { id: 50, spaceId: 1, parentId: 20, name: "Гормоны", position: 1, batch: 2 },
  ],
  exercises: [
    ...[1, 2, 3].map((n) => ({
      id: 500 + n,
      deckId: n === 3 ? 50 : 21,
      exercise: {
        kind: "flashcard" as const,
        front: `Вопрос ${n}`,
        back: "Ответ",
        reversible: false,
      },
      tags: [],
      batch: n === 3 ? 2 : 1,
    })),
  ],
  log: [{ exerciseId: 501, at: NOW().toISOString(), rating: "good" }],
  batches: [
    { id: 1, client: "Claude", createdAt: "2026-12-10T10:00:00Z" },
    { id: 2, client: "", createdAt: "2026-12-11T10:00:00Z" },
  ],
};

describe("Undoing an addition", () => {
  const rows = () =>
    within(screen.getByRole("list", { name: "Что добавили программы" })).getAllByRole("listitem");
  const dialog = () => within(screen.getByRole("dialog", { name: "Отменить это добавление?" }));

  it("says what stays, and leaves what the learner answered", async () => {
    const { user, backend, container } = await settings(added);
    await screen.findByRole("list", { name: "Что добавили программы" });
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toHaveTextContent(/Гормоны.*ИИ-программа.*1 упражнение и 1 тема/);
    expect(rows()[1]).toHaveTextContent(/Цикл Кребса.*Claude.*2 упражнения/);
    await user.click(within(rows()[1] as HTMLElement).getByRole("button"));
    await screen.findByRole("dialog");
    expect(dialog().getByText("Из библиотеки удалится: 1 упражнение.")).toBeInTheDocument();
    expect(dialog().getByText(/^1 упражнение останется: вы на них/)).toBeInTheDocument();
    await expectAccessible(container);
    await user.click(dialog().getByRole("button", { name: "Удалить добавленное" }));
    expect(await screen.findByText("Удалено: 1 упражнение")).toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect((await backend.listExercises(21)).map((e) => e.id)).toEqual([501]);
  });

  it("removes the answered ones too when asked", async () => {
    const { user, backend } = await settings(added);
    await screen.findByRole("list", { name: "Что добавили программы" });
    await user.click(within(rows()[1] as HTMLElement).getByRole("button"));
    await screen.findByRole("dialog");
    await user.click(
      dialog().getByRole("checkbox", { name: "Удалить и это 1 упражнение вместе с ответами" }),
    );
    expect(dialog().getByText("Из библиотеки удалится: 2 упражнения.")).toBeInTheDocument();
    await user.click(dialog().getByRole("button", { name: "Удалить добавленное" }));
    await screen.findByText("Удалено: 2 упражнения");
    expect(await backend.listExercises(21)).toEqual([]);
  });

  it("takes the new topic away from the sidebar, and nothing on cancel", async () => {
    const { user } = await settings(added);
    const sidebar = within(screen.getByRole("navigation", { name: "Темы" }));
    await screen.findByRole("list", { name: "Что добавили программы" });
    const undo = () => user.click(within(rows()[0] as HTMLElement).getByRole("button"));
    await undo();
    await screen.findByRole("dialog");
    await user.click(dialog().getByRole("button", { name: "Отмена" }));
    expect(sidebar.getByText("Гормоны")).toBeInTheDocument();
    await undo();
    await screen.findByRole("dialog");
    await user.click(dialog().getByRole("button", { name: "Удалить добавленное" }));
    await waitFor(() => expect(sidebar.queryByText("Гормоны")).not.toBeInTheDocument());
  });

  it("removes nothing when everything left was answered, unless told to", async () => {
    const { user } = await settings({
      ...added,
      exercises: (added.exercises ?? []).filter((e) => e.id === 501),
      decks: sampleLibrary.decks ?? [],
    });
    await screen.findByRole("list", { name: "Что добавили программы" });
    await user.click(within(rows()[0] as HTMLElement).getByRole("button"));
    await screen.findByRole("dialog");
    expect(dialog().getByText(/ничего не осталось/)).toBeInTheDocument();
    const confirm = dialog().getByRole("button", { name: "Удалить добавленное" });
    expect(confirm).toBeDisabled();
    await user.click(dialog().getByRole("checkbox"));
    expect(confirm).toBeEnabled();
  });

  it("reports a failure", async () => {
    const backend = createMemoryBackend(added, { now: NOW });
    vi.spyOn(backend, "previewMcpUndo").mockRejectedValue(new Error("gone"));
    const { user } = renderApp({ backend, route: { name: "settings" } });
    await screen.findByRole("list", { name: "Что добавили программы" });
    await user.click(within(rows()[0] as HTMLElement).getByRole("button"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось отменить");
  });
});
