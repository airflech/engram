import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api";
import type { Backend } from "../../lib/backend";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { sampleLibrary } from "../../fixtures/library";
import { NOW, renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";

const pack = (extra = {}) =>
  JSON.stringify({
    title: "Клетка",
    description: "Органеллы и деление",
    decks: [
      {
        name: "Анатомия",
        exercises: [{ kind: "true_false", statement: "У бактерий есть ядро", answer: false }],
        decks: [
          {
            name: "Органеллы",
            exercises: [
              { kind: "flashcard", front: "Митохондрия", back: "АТФ", tags: ["клетка"] },
              { kind: "flash", front: "x" },
            ],
          },
        ],
      },
    ],
    ...extra,
  });

const open = async () => {
  const view = renderApp();
  await view.user.click(await screen.findByRole("button", { name: "Импорт" }));
  expect(await screen.findByRole("heading", { name: "Импорт упражнений" })).toBeInTheDocument();
  return view;
};

const paste = async (user: ReturnType<typeof renderApp>["user"], text: string) => {
  fireEvent.change(await screen.findByLabelText("Ответ нейросети"), { target: { value: text } });
  await user.click(screen.getByRole("button", { name: "Проверить" }));
};

describe("Import", () => {
  it("previews what an AI wrote, then adds it to a new space", async () => {
    const { user, container } = await open();
    expect(screen.getByRole("button", { name: "Проверить" })).toBeDisabled();
    await paste(user, `Вот пакет:\n\`\`\`json\n${pack()}\n\`\`\`\nУдачи!`);

    expect(await screen.findByRole("heading", { name: "Клетка" })).toBeInTheDocument();
    expect(screen.getByText("Органеллы и деление")).toBeInTheDocument();
    expect(screen.getByText("2 упражнения в 2 темах.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Не войдёт 1 упражнение" })).toBeInTheDocument();
    expect(screen.getByText("1 упражнение, не войдёт 1 упражнение")).toBeInTheDocument();
    const issues = screen.getByRole("region", { name: "Не войдёт 1 упражнение" });
    expect(within(issues).getByText("Анатомия › Органеллы, упражнение 2")).toBeInTheDocument();
    expect(within(issues).getByText(/^Неизвестный тип «flash»/)).toBeInTheDocument();
    await expectAccessible(container);

    const name = screen.getByLabelText("Название пространства");
    expect(name).toHaveValue("Клетка");
    await user.clear(name);
    expect(screen.getByText("Назовите пространство")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Импортировать/ })).toBeDisabled();
    await user.type(name, "Биология");
    await user.click(screen.getByRole("button", { name: "Импортировать 2 упражнения" }));

    expect(
      await screen.findByRole("heading", { name: "Добавлено 2 упражнения" }),
    ).toBeInTheDocument();
    expect(screen.getByText("В пространство «Биология».")).toBeInTheDocument();
    expect(screen.getByText("Новых тем: 2.")).toBeInTheDocument();
    expect(screen.getByText("Пропущены из-за ошибок: 1.")).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Темы" })).getByText("Биология"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Открыть «Анатомия»" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Анатомия" })).toBeInTheDocument();
  });

  it("merges into an existing space and does not add the same exercises twice", async () => {
    const { user } = await open();
    await paste(user, pack());
    await user.click(await screen.findByRole("radio", { name: "В «Медуниверситет, 2 курс»" }));
    expect(screen.queryByLabelText("Название пространства")).not.toBeInTheDocument();
    expect(screen.getByText(/Темы с такими же названиями объединятся/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Импортировать 2 упражнения" }));
    expect(await screen.findByText("Новых тем: 1.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Импортировать ещё" }));
    await paste(user, pack());
    await user.click(await screen.findByRole("radio", { name: "В «Медуниверситет, 2 курс»" }));
    await user.click(screen.getByRole("button", { name: "Импортировать 2 упражнения" }));
    expect(
      await screen.findByRole("heading", { name: "Новых упражнений нет" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Уже были в библиотеке и не добавлены повторно: 2."),
    ).toBeInTheDocument();
  });

  it("explains what is wrong with a file", async () => {
    const { user } = await open();
    await paste(user, "это не JSON");
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Это не JSON:/);
    await paste(user, pack({ format: "anki" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Это не пакет engram: format = «anki», а нужно «engram-pack».",
    );
    await paste(
      user,
      JSON.stringify({ title: "x", decks: [{ name: "A", exercises: [{ kind: "nope" }] }] }),
    );
    expect(await screen.findByText("Ни одно упражнение не прошло проверку.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Импортировать/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Выбрать другой" }));

    const input = document.querySelector<HTMLInputElement>("input[type=file]") as HTMLInputElement;
    await user.upload(input, new File(["PK\x03\x04"], "deck.apkg"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/архивы открываются в приложении/);
  });

  it("reads a table of flashcards from a picked or dropped file", async () => {
    const { user } = await open();
    const input = document.querySelector<HTMLInputElement>("input[type=file]") as HTMLInputElement;
    expect(input).toHaveAttribute("accept", expect.stringContaining(".apkg"));
    await user.upload(
      input,
      new File(["Вопрос;Ответ\nNa;натрий\nK;калий;химия\n;пусто"], "Элементы.csv"),
    );
    expect(await screen.findByRole("heading", { name: "Элементы" })).toBeInTheDocument();
    expect(screen.getByText("2 упражнения в одной теме.")).toBeInTheDocument();
    expect(screen.getByText("Элементы, строка 4")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Выбрать другой" }));

    const zone = screen.getByText("или перетащите его сюда").parentElement as HTMLElement;
    fireEvent.dragOver(zone);
    expect(zone).toHaveAttribute("data-dragging");
    fireEvent.dragLeave(zone);
    expect(zone).not.toHaveAttribute("data-dragging");
    fireEvent.drop(zone, { dataTransfer: { files: [new File([pack()], "клетка.json")] } });
    expect(await screen.findByRole("heading", { name: "Клетка" })).toBeInTheDocument();
  });

  it("copies the request for an AI with the topic filled in", async () => {
    const { user } = await open();
    // user-event installs its own clipboard on setup; replace it after.
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await user.type(screen.getByLabelText("Тема"), "Цикл Кребса");
    await user.clear(screen.getByLabelText("Упражнений"));
    await user.type(screen.getByLabelText("Упражнений"), "500");
    await user.click(screen.getByRole("button", { name: "Скопировать запрос" }));
    expect(screen.getByRole("button", { name: "Запрос скопирован" })).toBeInTheDocument();
    const prompt = writeText.mock.lastCall?.[0] as string;
    expect(prompt).toContain("Тема: Цикл Кребса\nСколько упражнений: 200\n");
    expect(prompt).toContain('"format": "engram-pack"');

    writeText.mockRejectedValue(new Error("denied"));
    await user.type(screen.getByLabelText("Тема"), "!");
    await user.click(screen.getByRole("button", { name: "Скопировать запрос" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Не удалось скопировать запрос/);
  });

  it("keeps the library as it was when importing fails", async () => {
    const base = createMemoryBackend(sampleLibrary, { now: NOW });
    const backend: Backend = {
      ...base,
      importPending: () => Promise.reject(new Error("disk")),
    };
    const { user } = renderApp({ backend, route: { name: "import" } });
    await paste(user, pack());
    await user.click(await screen.findByRole("button", { name: "Импортировать 2 упражнения" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось импортировать. Ничего не добавлено, попробуйте ещё раз.",
    );
  });

  it("asks to rename a new space whose name is taken, keeping the file", async () => {
    const base = createMemoryBackend(sampleLibrary, { now: NOW });
    const { user } = renderApp({ backend: base, route: { name: "import" } });
    await paste(user, pack());
    const name = await screen.findByLabelText("Название пространства");
    await user.clear(name);
    await user.type(name, "английский b2");
    await user.click(screen.getByRole("button", { name: "Импортировать 2 упражнения" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Пространство с таким названием уже есть/,
    );
    await user.clear(name);
    await user.type(name, "Новое");
    await user.click(screen.getByRole("button", { name: "Импортировать 2 упражнения" }));
    expect(await screen.findByText("В пространство «Новое».")).toBeInTheDocument();
  });

  it("asks to read the file again when the app no longer has it", async () => {
    const base = createMemoryBackend(sampleLibrary, { now: NOW });
    const backend: Backend = {
      ...base,
      importPending: () =>
        Promise.reject(new ApiError({ kind: "not_found", message: "nothing read", issues: [] })),
    };
    const { user } = renderApp({ backend, route: { name: "import" } });
    await paste(user, pack());
    await user.click(await screen.findByRole("button", { name: "Импортировать 2 упражнения" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Файл нужно прочитать заново");
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Импорт упражнений" })).toBeInTheDocument(),
    );
  });
});

describe("Export", () => {
  it("saves a topic or a space to a file from its menu", async () => {
    const base = createMemoryBackend(sampleLibrary, { now: NOW });
    const exportPack = vi
      .fn<Backend["exportPack"]>()
      .mockResolvedValueOnce("Анатомия.engram")
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("x"));
    const { user } = renderApp({ backend: { ...base, exportPack } });
    await user.click(await screen.findByRole("button", { name: "Действия с темой «Анатомия»" }));
    await user.click(screen.getByRole("menuitem", { name: "Сохранить в файл…" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Сохранено в файл «Анатомия.engram».",
    );
    expect(exportPack).toHaveBeenLastCalledWith({ type: "deck", id: expect.any(Number) });

    await user.click(
      screen.getByRole("button", { name: "Действия с пространством «Медуниверситет, 2 курс»" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Сохранить в файл…" }));
    await waitFor(() => expect(exportPack).toHaveBeenCalledTimes(2));
    expect(exportPack).toHaveBeenLastCalledWith({ type: "space", id: expect.any(Number) });
    expect(screen.queryByText(/Сохранено в файл/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Действия с темой «Анатомия»" }));
    await user.click(screen.getByRole("menuitem", { name: "Сохранить в файл…" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось сохранить файл.");
  });
});
