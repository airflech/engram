import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Exercise } from "../../lib/bindings";
import type { Backend } from "../../lib/backend";
import { createMemoryBackend, type MemorySeed } from "../../lib/memoryBackend";
import { NOW, renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";

const seedOf = (...exercises: Exercise[]): MemorySeed => ({
  spaces: [{ id: 1, name: "Школа" }],
  decks: [
    { id: 10, spaceId: 1, parentId: null, name: "Химия", position: 0 },
    { id: 11, spaceId: 1, parentId: 10, name: "Металлы", position: 0 },
  ],
  exercises: exercises.map((exercise, i) => ({ id: 100 + i, deckId: 11, exercise, tags: [] })),
});

const begin = async (seed: MemorySeed, backend?: Backend) => {
  const view = renderApp({ seed, ...(backend && { backend }), route: { name: "session" } });
  await screen.findByRole("progressbar", { name: "Сессия" });
  return view;
};

describe("Session", () => {
  it("does not count the hours a card was left open", async () => {
    const seed = seedOf({ kind: "true_false", statement: "Железо — металл", answer: true });
    const backend = createMemoryBackend(seed, { now: NOW });
    const answer = vi.spyOn(backend, "answer");
    const { user } = await begin(seed, backend);
    const shown = performance.now();
    const clock = vi.spyOn(performance, "now").mockImplementation(() => shown + 9 * 3_600_000);
    await user.keyboard("1");
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    clock.mockRestore();
    expect(await screen.findByRole("status")).toHaveTextContent("Верно");
    expect(answer.mock.calls[0]?.[2]).toBeLessThanOrEqual(10 * 60_000);
  });

  it("starts from Today and leaves at once when nothing was answered", async () => {
    const { user } = renderApp({
      seed: seedOf({ kind: "true_false", statement: "Железо — металл", answer: true }),
    });
    await screen.findByRole("button", { name: /Начать повторение/ });
    await user.keyboard("{Enter}");
    expect(await screen.findByText("1 из 1")).toBeInTheDocument();
    expect(screen.getByText("Химия › Металлы")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Темы" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(await screen.findByRole("button", { name: /Начать повторение/ })).toBeInTheDocument();
  });

  it("does not run through the cards while Enter is held down", async () => {
    const { user } = await begin(
      seedOf(
        { kind: "type_in", prompt: "Столица Франции?", answers: ["Париж"] },
        { kind: "type_in", prompt: "Столица Италии?", answers: ["Рим"] },
      ),
    );
    await user.type(screen.getByRole("textbox"), "Лион");
    await user.keyboard("{Enter>}");
    expect(await screen.findByRole("button", { name: /Дальше/ })).toHaveFocus();
    await user.keyboard("{Enter>3/}");
    expect(screen.getByRole("button", { name: /Дальше/ })).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("button", { name: /Дальше/ })).not.toBeInTheDocument();
  });

  it("shows the answer to a card once, however long the key is held", async () => {
    const { user } = await begin(
      seedOf({ kind: "flashcard", front: "Вода", back: "H2O", reversible: false }),
    );
    await user.keyboard("{Enter>4/}");
    expect(await screen.findByText("H2O")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Вспомнил/ })).toBeInTheDocument();
  });

  it("checks true or false with confidence, and explains", async () => {
    const { user, container } = await begin(
      seedOf({
        kind: "true_false",
        statement: "Ртуть — твёрдый металл",
        answer: false,
        explanation: "Ртуть при комнатной температуре жидкая.",
        hint: "градусник",
      }),
    );
    expect(screen.getByRole("heading", { name: "Верно или неверно?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Выберите: верно или неверно");
    await user.keyboard("h");
    expect(screen.getByText("градусник")).toBeInTheDocument();
    await user.keyboard("2");
    await user.click(screen.getByRole("radio", { name: "Точно знаю" }));
    await expectAccessible(container);
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("Верно");
    expect(screen.getByText("Ртуть при комнатной температуре жидкая.")).toBeInTheDocument();
    expect(screen.getByText("Следующий раз — через 4 дня.")).toBeInTheDocument();
    expect(screen.getByText("Неверно").closest("label")).toHaveAttribute("data-state", "right");
    await user.click(screen.getByRole("button", { name: /Дальше/ }));
    expect(await screen.findByRole("heading", { name: "На сегодня всё" })).toBeInTheDocument();
    expect(
      screen.getByText(/1 упражнение за 1 минуту. С первого раза вспомнилось 1 из 1./),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Готово" }));
    expect(await screen.findByRole("navigation", { name: "Темы" })).toBeInTheDocument();
  });

  it("marks options, and brings a wrong answer back in the same session", async () => {
    const { user } = await begin(
      seedOf(
        {
          kind: "multiple_choice",
          prompt: "Какие металлы щелочные?",
          options: [
            { text: "Натрий", correct: true },
            { text: "Железо", correct: false },
            { text: "Калий", correct: true },
          ],
        },
        {
          kind: "multiple_choice",
          prompt: "Самый лёгкий металл?",
          options: [
            { text: "Литий", correct: true },
            { text: "Свинец", correct: false },
          ],
        },
      ),
    );
    expect(screen.getByRole("heading", { name: "Отметьте все верные ответы" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Натрий/ }));
    await user.click(screen.getByRole("checkbox", { name: /Железо/ }));
    await user.click(screen.getByRole("checkbox", { name: /Железо/ }));
    await user.click(screen.getByRole("checkbox", { name: /Железо/ }));
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("Неверно");
    expect(
      screen.getByText("Вернётся через несколько минут, в этой же сессии."),
    ).toBeInTheDocument();
    const state = (name: string) =>
      screen.getByText(name).closest("label")?.getAttribute("data-state");
    expect([state("Натрий"), state("Железо"), state("Калий")]).toEqual([
      "right",
      "wrong",
      "missed",
    ]);
    expect(screen.getByText("1 из 2")).toBeInTheDocument();
    expect(screen.getByText("ещё 1 на повтор")).toBeInTheDocument();
    await user.keyboard("{Enter}");

    expect(
      await screen.findByRole("heading", { name: "Выберите верный ответ" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Выберите ответ");
    const options = screen
      .getAllByRole("radio")
      .filter((r) => r.getAttribute("name") === "options");
    const literal = options.findIndex((r) => r.closest("label")?.textContent?.includes("Литий"));
    await user.keyboard(String(literal + 1));
    expect(options[literal]).toBeChecked();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("status")).toHaveTextContent("Верно");
    await user.click(screen.getByRole("button", { name: /Дальше/ }));

    expect(await screen.findByText("Повтор, осталось 1")).toBeInTheDocument();
    expect(screen.getByText("Какие металлы щелочные?")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(await screen.findByRole("heading", { name: "На сегодня всё" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Забылось — вернётся скоро" })).getByText(
        "Какие металлы щелочные?",
      ),
    ).toBeInTheDocument();
  });

  it("checks typed answers and cloze gaps, forgiving typos", async () => {
    const { user } = await begin(
      seedOf(
        { kind: "type_in", prompt: "Символ натрия?", answers: ["Na"] },
        { kind: "cloze", text: "Железо ржавеет в {{c1::воде}} и на {{c2::воздухе::где мы дышим}}" },
        { kind: "type_in", prompt: "Самый тугоплавкий металл", answers: ["вольфрам"] },
      ),
    );
    await user.type(screen.getByLabelText("Ваш ответ"), "Na{Enter}");
    expect(await screen.findByRole("status")).toHaveTextContent("Верно");
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("heading", { name: "Вставьте пропуски" })).toBeInTheDocument();
    expect(screen.getByLabelText("Пропуск 1")).toHaveFocus();
    await user.type(screen.getByLabelText("Пропуск 1"), "огне");
    await user.type(screen.getByLabelText("Пропуск 2, подсказка: где мы дышим"), "воздухе{Enter}");
    expect(await screen.findByRole("status")).toHaveTextContent("Неверно, верно 1 из 2");
    expect(screen.getByText("огне").tagName).toBe("S");
    expect(screen.getByText("воде")).toBeInTheDocument();
    await user.keyboard("{Enter}");

    await user.type(await screen.findByLabelText("Ваш ответ"), "вольфрем{Enter}");
    expect(await screen.findByRole("status")).toHaveTextContent("Почти верно");
    expect(screen.getByText(/Засчитано, но правильно пишется/)).toHaveTextContent("вольфрам");
  });

  it("reveals self-rated kinds and takes the rating from a key or a click", async () => {
    const { user, backend } = await begin(
      seedOf(
        { kind: "flashcard", front: "Формула воды", back: "H₂O", reversible: false },
        {
          kind: "free_recall",
          prompt: "Почему металлы проводят ток?",
          reference: "Свободные электроны",
        },
      ),
    );
    const spy = vi.spyOn(backend, "answer");
    expect(screen.getByText("Формула воды")).toBeInTheDocument();
    await user.keyboard(" ");
    expect(await screen.findByText("H₂O")).toBeInTheDocument();
    expect(await screen.findByText("1 дн")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Вспомнил/ })).toHaveFocus();
    await user.keyboard("4");

    await user.type(await screen.findByLabelText(/Ваш ответ/), "из-за электронов");
    await user.click(screen.getByRole("button", { name: /Показать ответ/ }));
    expect(screen.getByText("Свободные электроны")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /С трудом/ }));

    // "С трудом" brings it back within minutes.
    expect(await screen.findByText("Повтор, осталось 1")).toBeInTheDocument();
    expect(spy.mock.calls.map(([, a]) => (a.type === "self_rated" ? a.rating : a.type))).toEqual([
      "easy",
      "hard",
    ]);
  });

  it("checks an order, pairs and groups, and shows what was wrong", async () => {
    const { user, backend } = await begin(
      seedOf(
        { kind: "ordering", prompt: "По активности", items: ["Калий", "Натрий", "Медь"] },
        {
          kind: "matching",
          prompt: "Металл и цвет пламени",
          pairs: [
            { left: "Натрий", right: "жёлтый" },
            { left: "Калий", right: "фиолетовый" },
            { left: "Медь", right: "зелёный" },
          ],
        },
        {
          kind: "categorize",
          prompt: "Щелочные или нет?",
          categories: [
            { name: "Щелочные", items: ["Na", "K"] },
            { name: "Переходные", items: ["Fe"] },
          ],
        },
      ),
    );
    const spy = vi.spyOn(backend, "answer");

    // Ordering: arrange with the arrow buttons into Калий, Натрий, Медь.
    expect(screen.getByRole("heading", { name: "Расставьте по порядку" })).toBeInTheDocument();
    const rows = () =>
      within(screen.getByRole("list", { name: "Порядок" }))
        .getAllByRole("listitem")
        .map((li) => li.textContent?.replace(/[⋮↑↓\d]/g, "").trim());
    const start = rows();
    expect(start).not.toEqual(["Калий", "Натрий", "Медь"]);
    expect(screen.getByRole("button", { name: `Выше: ${start[0]}` })).toBeDisabled();
    const place = async (name: string, at: number) => {
      while (rows().indexOf(name) > at)
        await user.click(screen.getByRole("button", { name: `Выше: ${name}` }));
      while (rows().indexOf(name) < at)
        await user.click(screen.getByRole("button", { name: `Ниже: ${name}` }));
    };
    await place("Калий", 0);
    expect(screen.getByRole("button", { name: "Ниже: Калий" })).toHaveFocus();
    await place("Медь", 1);
    expect(rows()).toEqual(["Калий", "Медь", "Натрий"]);
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("Неверно, верно 1 из 3");
    expect(screen.getByText("на месте")).toBeInTheDocument();
    expect(screen.getByText("должно быть 2-м")).toBeInTheDocument();
    expect(screen.getByText("должно быть 3-м")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Дальше/ }));

    // Matching: the first row is active; a match used twice swaps places.
    expect(await screen.findByRole("heading", { name: "Сопоставьте пары" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Сопоставьте все пары");
    const left = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
    expect(left("Натрий")).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "фиолетовый" }));
    expect(left("Калий")).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "фиолетовый (уже к «Натрий»)" }));
    expect(left("Натрий")).toHaveTextContent("?");
    expect(left("Калий")).toHaveTextContent("фиолетовый");
    await user.click(left("Натрий"));
    await user.click(screen.getByRole("button", { name: "зелёный" }));
    await user.click(screen.getByRole("button", { name: "жёлтый" }));
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("Неверно, верно 1 из 3");
    expect(left("Натрий")).toHaveAttribute("data-state", "wrong");
    expect(left("Натрий")).toHaveTextContent("верно: жёлтый");
    expect(left("Калий")).toHaveAttribute("data-state", "right");
    await user.click(screen.getByRole("button", { name: /Дальше/ }));

    // Grouping: every item needs a group.
    expect(
      await screen.findByRole("heading", { name: "Разложите по группам" }),
    ).toBeInTheDocument();
    const group = (item: string, name: string) =>
      within(screen.getByRole("group", { name: item })).getByRole("radio", { name });
    await user.click(group("Na", "Щелочные"));
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Разложите все элементы по группам");
    await user.click(group("K", "Щелочные"));
    await user.click(group("Fe", "Щелочные"));
    await user.click(screen.getByRole("radio", { name: "Точно знаю" }));
    await user.click(screen.getByRole("button", { name: /^Проверить/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("Неверно, верно 2 из 3");
    const fe = screen.getByText("Fe").closest("li") as HTMLElement;
    expect(fe).toHaveAttribute("data-state", "wrong");
    expect(fe).toHaveTextContent("Щелочные верно: Переходные");

    expect(spy.mock.calls.map(([, a]) => (a.type === "response" ? a.response : null))).toEqual([
      { kind: "ordering", order: [0, 2, 1] },
      { kind: "matching", chosen: [2, 1, 0] },
      { kind: "categorize", placement: [0, 0, 0] },
    ]);
  });

  it("asks a two-way flashcard from either side", async () => {
    const seed = seedOf(
      ...Array.from({ length: 6 }, (_, i): Exercise => ({
        kind: "flashcard",
        front: `Вопрос ${i}`,
        back: `Ответ ${i}`,
        reversible: true,
      })),
    );
    const { user } = await begin(seed);
    const asked: string[] = [];
    for (let i = 0; i < 6; i++) {
      const q = await screen.findByText(/^(Вопрос|Ответ) \d$/);
      asked.push(q.textContent?.split(" ")[0] ?? "");
      await user.keyboard(" ");
      await screen.findAllByText(/^(Вопрос|Ответ) \d$/);
      await user.keyboard("3");
    }
    expect(new Set(asked)).toEqual(new Set(["Вопрос", "Ответ"]));
  });

  it("shows pictures and reports a failed answer", async () => {
    const base = createMemoryBackend(
      {
        ...seedOf({
          kind: "image_occlusion",
          image: "c.png",
          regions: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.2, label: "ядро" }],
        }),
        media: { "c.png": "/c.png" },
      },
      { now: NOW },
    );
    let fail = true;
    const backend: Backend = {
      ...base,
      answer: (...args) => (fail ? Promise.reject(new Error("disk")) : base.answer(...args)),
    };
    const { user } = await begin({}, backend);
    expect(screen.getByRole("img", { name: "Схема" })).toHaveAttribute("src", "/c.png");
    expect(screen.getByRole("list", { name: "Скрытые подписи" })).toHaveTextContent("1");
    await user.keyboard(" ");
    expect(screen.getByRole("list", { name: "Подписи" })).toHaveTextContent("ядро");
    await user.keyboard("3");
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось сохранить ответ");
    fail = false;
    await user.keyboard("3");
    expect(await screen.findByRole("heading", { name: "На сегодня всё" })).toBeInTheDocument();
  });

  it("handles an empty queue and a queue that fails to load", async () => {
    const { user } = renderApp({ seed: seedOf(), route: { name: "session" } });
    expect(
      await screen.findByRole("heading", { name: "На сегодня всё повторено" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Готово" }));

    const broken: Backend = {
      ...createMemoryBackend(seedOf()),
      todayQueue: () => Promise.reject(new Error("x")),
    };
    renderApp({ backend: broken, route: { name: "session" } });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось собрать упражнения на сегодня.",
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Вернуться" }).at(-1) as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  const cards = () =>
    seedOf(
      { kind: "flashcard", front: "Fe", back: "железо", reversible: false },
      { kind: "type_in", prompt: "Символ натрия?", answers: ["Na"] },
    );

  it("takes back a wrong press and asks the card again", async () => {
    const { user, backend } = await begin(cards());
    expect(screen.getByRole("button", { name: /^Отменить ответ/ })).toBeDisabled();
    await user.keyboard(" ");
    await user.keyboard("1");
    expect(await screen.findByText("Символ натрия?")).toBeInTheDocument();
    expect(screen.getByText("ещё 1 на повтор")).toBeInTheDocument();

    // The empty answer field has the focus; there is no text for Ctrl+Z to undo.
    await user.keyboard("{Control>}z{/Control}");
    expect(await screen.findByText("Fe")).toBeInTheDocument();
    expect(screen.getByText("1 из 2")).toBeInTheDocument();
    expect(screen.queryByText("ещё 1 на повтор")).not.toBeInTheDocument();
    expect((await backend.stats(NOW())).goal.done).toBe(0);

    await user.keyboard(" ");
    await user.keyboard("4");
    const field = await screen.findByLabelText("Ваш ответ");
    // With text in the field Ctrl+Z is about the text.
    await user.type(field, "Na");
    await user.keyboard("{Control>}z{/Control}");
    expect(screen.getByText("Символ натрия?")).toBeInTheDocument();
  });

  it("takes back the last answer from the summary", async () => {
    const { user } = await begin(cards());
    await user.keyboard(" ");
    await user.keyboard("4");
    await user.type(await screen.findByLabelText("Ваш ответ"), "Na{Enter}");
    await user.click(await screen.findByRole("button", { name: /Дальше/ }));
    await screen.findByRole("heading", { name: "На сегодня всё" });
    await user.click(screen.getByRole("button", { name: /^Отменить последний ответ/ }));
    expect(await screen.findByLabelText("Ваш ответ")).toHaveValue("");
    expect(screen.getByText("2 из 2")).toBeInTheDocument();
  });

  it("says so when an answer cannot be taken back", async () => {
    const backend: Backend = {
      ...createMemoryBackend(cards(), { now: NOW }),
      undoAnswer: () => Promise.reject(new Error("no")),
    };
    const { user } = await begin(cards(), backend);
    await user.keyboard(" ");
    await user.keyboard("4");
    await screen.findByText("Символ натрия?");
    await user.click(screen.getByRole("button", { name: /^Отменить ответ/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось отменить ответ");
    expect(screen.getByText("Символ натрия?")).toBeInTheDocument();
  });
});
