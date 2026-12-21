import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { sampleLibrary } from "../../fixtures/library";
import { ApiError } from "../../lib/api";
import type { Backend } from "../../lib/backend";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";
import { pngFile } from "../../test/pictures";
import { fireEvent } from "@testing-library/react";

const NEW = { name: "new-exercise", deckId: 21 } as const;
const preview = () => screen.getByRole("complementary", { name: "Предпросмотр" });
const reject = (error: ApiError) => () => Promise.reject(error);

describe("ExerciseEditor", () => {
  it("adds every tag of a pasted list", async () => {
    const { user } = renderApp({ route: NEW });
    const tags = await screen.findByLabelText("Теги");
    await user.click(tags);
    await user.paste("химия, металлы, экзамен,");
    for (const tag of ["#химия", "#металлы", "#экзамен"])
      expect(screen.getByText(tag)).toBeInTheDocument();
  });

  it("creates a flashcard with a formula, tags and a live preview", async () => {
    const { user, container, backend } = renderApp({ route: NEW });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Новое упражнение" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Карточка/ })).toBeChecked();
    expect(within(preview()).getAllByText("Здесь появится текст упражнения")).toHaveLength(2);

    await user.type(screen.getByLabelText("Вопрос"), "Формула площади круга");
    await user.type(screen.getByLabelText("Ответ"), "$S = \\pi r^2$");
    expect(within(preview()).getByText("Формула площади круга")).toBeInTheDocument();
    expect(preview().querySelector(".katex")).not.toBeNull();

    const tags = screen.getByLabelText("Теги");
    await user.type(tags, "формулы{Enter}геометрия,");
    await user.type(tags, "#Формулы{Enter}");
    expect(
      screen
        .getAllByRole("button", { name: /^Убрать тег/ })
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Убрать тег формулы", "Убрать тег геометрия"]);
    await user.click(screen.getByRole("button", { name: "Убрать тег геометрия" }));
    await user.type(tags, "x{Backspace}{Backspace}");
    await user.type(tags, "экзамен");
    await expectAccessible(container);

    await user.click(screen.getByRole("button", { name: /^Сохранить(?! и)/ }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Формула площади круга")).toBeInTheDocument();
    const added = (await backend.listExercises(21)).at(-1);
    expect(added?.exercise).toEqual({
      kind: "flashcard",
      front: "Формула площади круга",
      back: "$S = \\pi r^2$",
      reversible: false,
    });
    expect(added?.tags).toEqual(["экзамен"]);
  });

  it("saves and starts the next one, keeping kind and tags", async () => {
    const { user, backend } = renderApp({ route: NEW });
    await user.click(await screen.findByRole("radio", { name: /Верно или нет/ }));
    await user.type(screen.getByLabelText("Утверждение"), "Сердце — мышца");
    await user.click(screen.getByLabelText("Неверно"));
    await user.click(screen.getByText("Подсказка и объяснение"));
    await user.type(screen.getByLabelText("Подсказка"), "орган");
    await user.type(screen.getByLabelText("Объяснение"), "Миокард — **мышечная** ткань");
    expect(within(preview()).getByText("мышечная").tagName).toBe("STRONG");
    expect(within(preview()).getByText("Неверно")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Теги"), "анатомия{Enter}");
    await user.click(screen.getByRole("button", { name: "Сохранить и добавить ещё" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Сохранено");
    expect(screen.getByRole("radio", { name: /Верно или нет/ })).toBeChecked();
    expect(screen.getByLabelText("Утверждение")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Убрать тег анатомия" })).toBeInTheDocument();
    const added = (await backend.listExercises(21)).at(-1);
    expect(added?.exercise).toEqual({
      kind: "true_false",
      statement: "Сердце — мышца",
      answer: false,
      hint: "орган",
      explanation: "Миокард — **мышечная** ткань",
    });
  });

  it("keeps the question when switching kinds, and renders each kind's fields", async () => {
    const { user } = renderApp({ route: NEW });
    await user.type(await screen.findByLabelText("Вопрос"), "Столица Франции?");
    const cases: [RegExp, string][] = [
      [/^Пропуски/, "Текст с пропусками"],
      [/^Выбор/, "Вариант 1"],
      [/^Верно или нет/, "Утверждение"],
      [/^Ввод ответа/, "Ответ"],
      [/^Порядок/, "1."],
      [/^Пары/, "Понятие 1"],
      [/^Группы/, "Группа 1"],
      [/^Объяснение/, "Образец ответа"],
      [/^Карточка/, "Ответ"],
    ];
    for (const [kind, field] of cases) {
      await user.click(screen.getByRole("radio", { name: kind }));
      expect(screen.getAllByLabelText(field)[0]).toBeInTheDocument();
      expect(screen.getAllByDisplayValue("Столица Франции?")).toHaveLength(1);
    }
    await user.click(screen.getByRole("radio", { name: /^Схема/ }));
    expect(screen.getByText("Выбрать картинку")).toBeInTheDocument();
  });

  it("edits list rows: options, answers, order, pairs and groups", async () => {
    const { user, backend } = renderApp({ route: NEW });
    await user.click(await screen.findByRole("radio", { name: /^Порядок/ }));
    await user.type(screen.getByLabelText("Задание"), "Этапы митоза");
    await user.type(screen.getByLabelText("1."), "Метафаза");
    await user.type(screen.getByLabelText("2."), "Профаза");
    await user.click(screen.getByRole("button", { name: "Поднять элемент 2" }));
    expect(screen.getByLabelText("1.")).toHaveValue("Профаза");
    expect(screen.getByRole("button", { name: "Поднять элемент 1" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Опустить элемент 1" }));
    await user.click(screen.getByRole("button", { name: "Поднять элемент 2" }));
    await user.click(screen.getByRole("button", { name: "Добавить элемент" }));
    expect(screen.getByLabelText("4.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Удалить элемент 4" }));
    expect(
      within(preview())
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Профаза", "Метафаза"]);
    await user.click(screen.getByRole("button", { name: /^Сохранить(?! и)/ }));
    await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" });
    expect((await backend.listExercises(21)).at(-1)?.exercise).toMatchObject({
      items: ["Профаза", "Метафаза"],
    });
  });

  it("fills choice, type-in, pairs, groups and free recall", async () => {
    const { user } = renderApp({ route: NEW });
    await user.click(await screen.findByRole("radio", { name: /^Выбор/ }));
    await user.type(screen.getByLabelText("Вопрос"), "Простые числа");
    await user.type(screen.getByLabelText("Вариант 1"), "2");
    await user.type(screen.getByLabelText("Вариант 2"), "3");
    await user.click(screen.getByRole("checkbox", { name: "Вариант 2 верный" }));
    await user.click(screen.getByRole("button", { name: "Добавить вариант" }));
    expect(
      within(preview())
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["2", "3", "2", "3"]);

    await user.click(screen.getByRole("radio", { name: /^Ввод ответа/ }));
    await user.type(screen.getByLabelText("Ответ"), "Париж");
    await user.click(screen.getByRole("button", { name: "Добавить другое написание" }));
    await user.type(screen.getByLabelText("Ещё вариант 1"), "Paris");
    expect(within(preview()).getByText("Paris")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /^Пары/ }));
    await user.type(screen.getByLabelText("Понятие 1"), "H₂O");
    await user.type(screen.getAllByLabelText("Соответствие").at(0) as HTMLElement, "вода");
    expect(within(preview()).getByText("H₂O — вода")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /^Группы/ }));
    await user.type(screen.getByLabelText("Группа 1"), "Металлы");
    await user.type(
      screen.getAllByLabelText("Элементы, по одному в строке").at(0) as HTMLElement,
      "Fe{Enter}Cu",
    );
    expect(within(preview()).getByText("Металлы: Fe, Cu")).toBeInTheDocument();
    expect(within(preview()).getByText(/Группы: Металлы/)).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /^Объяснение/ }));
    await user.type(screen.getByLabelText("Образец ответа"), "Потому что так");
    expect(within(preview()).getByText("Потому что так")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /^Карточка/ }));
    await user.click(screen.getByRole("checkbox", { name: /наоборот/ }));
    expect(screen.getByRole("checkbox", { name: /наоборот/ })).toBeChecked();
  });

  it("turns the selection into a cloze gap by button and by ⌘K", async () => {
    const { user } = renderApp({ route: NEW });
    await user.click(await screen.findByRole("radio", { name: /^Пропуски/ }));
    const text = screen.getByLabelText("Текст с пропусками") as HTMLTextAreaElement;
    await user.type(text, "Митохондрии синтезируют АТФ");
    text.setSelectionRange(24, 27);
    await user.click(screen.getByRole("button", { name: "Сделать выделенное пропуском" }));
    expect(text).toHaveValue("Митохондрии синтезируют {{c1::АТФ}}");
    text.setSelectionRange(0, 11);
    await user.keyboard("{Control>}k{/Control}");
    expect(text).toHaveValue("{{c2::Митохондрии}} синтезируют {{c1::АТФ}}");
    expect(within(preview()).getByText("____ синтезируют ____")).toBeInTheDocument();
    expect(
      within(preview())
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Митохондрии", "АТФ"]);
  });

  it("shows the core's validation issues at their fields", async () => {
    const issues = [
      { path: "prompt", message: "не должно быть пустым" },
      { path: "options[1].text", message: "не должно быть пустым" },
      { path: "options", message: "отметьте хотя бы один верный вариант (correct: true)" },
      { path: "weights", message: "странное поле" },
    ];
    const backend: Backend = {
      ...createMemoryBackend(sampleLibrary),
      addExercise: reject(new ApiError({ kind: "invalid_exercise", message: "x", issues })),
    };
    const { user } = renderApp({ backend, route: NEW });
    await user.click(await screen.findByRole("radio", { name: /^Выбор/ }));
    await user.type(screen.getByLabelText("Вариант 1"), "a");
    await user.click(screen.getByRole("checkbox", { name: "Вариант 1 верный" }));
    await user.type(screen.getByLabelText("Вариант 2"), "b");
    await user.keyboard("{Meta>}{Enter}{/Meta}");

    expect(await screen.findByLabelText("Вариант 2")).toHaveAccessibleDescription(
      "не должно быть пустым",
    );
    expect(screen.getByLabelText("Вопрос")).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText("отметьте хотя бы один верный вариант (correct: true)"),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("alert").at(-1)).toHaveTextContent(
      "Не сохранено: исправьте отмеченные поля. weights: странное поле",
    );
    expect(screen.queryByLabelText("Вариант 3")).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /^Пары/ }));
    expect(screen.queryByText(/Не сохранено/)).not.toBeInTheDocument();
  });

  it("explains other failures to save", async () => {
    const base = createMemoryBackend(sampleLibrary);
    const add = vi
      .fn<Backend["addExercise"]>()
      .mockRejectedValueOnce(new ApiError({ kind: "not_found", message: "", issues: [] }))
      .mockRejectedValueOnce(new Error("disk"));
    const { user } = renderApp({ backend: { ...base, addExercise: add }, route: NEW });
    await user.type(await screen.findByLabelText("Вопрос"), "Q");
    await user.click(screen.getByRole("button", { name: /^Сохранить(?! и)/ }));
    expect(
      await screen.findByText("Не сохранено: тему или упражнение уже удалили."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Сохранить(?! и)/ }));
    expect(
      await screen.findByText("Не удалось сохранить. Попробуйте ещё раз."),
    ).toBeInTheDocument();
  });

  it("edits an existing exercise and keeps its kind", async () => {
    const { user, backend } = renderApp({
      route: { name: "edit-exercise", deckId: 21, exerciseId: 100 },
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Ввод ответа" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Карточка/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Вопрос")).toHaveValue(
      "Какой фермент превращает изоцитрат в α-кетоглутарат?",
    );
    expect(screen.getByLabelText("Объяснение")).toHaveValue(
      "Реакция идёт с выделением CO₂ и восстановлением NAD⁺.",
    );
    expect(screen.getByRole("button", { name: "Убрать тег экзамен" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Сохранить и добавить ещё" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Добавить другое написание" }));
    await user.type(screen.getByLabelText("Ещё вариант 1"), "ИДГ");
    await user.click(screen.getByRole("button", { name: "Убрать тег ферменты" }));
    await user.click(screen.getByRole("button", { name: /^Сохранить(?! и)/ }));
    await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" });
    const saved = await backend.getExercise(100);
    expect(saved.exercise).toMatchObject({ answers: ["изоцитратдегидрогеназа", "ИДГ"] });
    expect(saved.tags).toEqual(["экзамен"]);
  });

  it("deletes an exercise after confirming", async () => {
    const { user, backend } = renderApp({
      route: { name: "edit-exercise", deckId: 21, exerciseId: 102 },
    });
    await user.click(await screen.findByRole("button", { name: "Удалить" }));
    const dialog = screen.getByRole("dialog", { name: "Удалить упражнение?" });
    await user.click(within(dialog).getByRole("button", { name: "Отмена" }));
    await user.click(screen.getByRole("button", { name: "Удалить" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Удалить" }));
    await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" });
    await waitFor(async () =>
      expect((await backend.listExercises(21)).map((e) => e.id)).not.toContain(102),
    );
  });

  it("reports a failed delete", async () => {
    const backend: Backend = {
      ...createMemoryBackend(sampleLibrary),
      deleteExercise: () => Promise.reject(new Error("x")),
    };
    const { user } = renderApp({
      backend,
      route: { name: "edit-exercise", deckId: 21, exerciseId: 102 },
    });
    await user.click(await screen.findByRole("button", { name: "Удалить" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Удалить" }));
    expect(await screen.findByText("Не удалось удалить. Попробуйте ещё раз.")).toBeInTheDocument();
  });

  it("says when the exercise is gone", async () => {
    const { user } = renderApp({ route: { name: "edit-exercise", deckId: 21, exerciseId: 999 } });
    expect(
      await screen.findByRole("heading", { name: "Упражнения больше нет" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Вернуться к теме" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" }),
    ).toBeInTheDocument();
  });

  it("builds a picture exercise: upload, mark parts, name them", async () => {
    const { user, backend, container } = renderApp({ route: NEW });
    await user.click(await screen.findByRole("radio", { name: /^Схема/ }));
    await user.click(screen.getByRole("button", { name: /^Сохранить(?! и)/ }));
    expect(await screen.findByText("Выберите картинку")).toBeInTheDocument();

    await user.upload(screen.getByLabelText("Выбрать картинку"), pngFile());
    const picture = await screen.findByRole("img", { name: "Схема упражнения" });
    expect(picture.getAttribute("src")).toMatch(/^data:image\/png/);
    expect(screen.queryByText("Выберите картинку")).not.toBeInTheDocument();

    // Draw a region: the stage is 400×200 on screen.
    const stage = container.querySelector<HTMLElement>("[data-stage]");
    if (!stage) throw new Error("no stage");
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 200 }) as DOMRect;
    fireEvent.pointerDown(stage, { button: 0, clientX: 40, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(stage, { clientX: 120, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(stage, { clientX: 120, clientY: 60, pointerId: 1 });
    expect(screen.getByLabelText("Подпись 1")).toHaveFocus();
    await user.keyboard("ядро");
    // A click without a drag adds nothing.
    fireEvent.pointerDown(stage, { button: 0, clientX: 300, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(stage, { clientX: 301, clientY: 100, pointerId: 1 });
    expect(screen.queryByLabelText("Подпись 2")).not.toBeInTheDocument();

    const region = screen.getByRole("button", { name: "Область 1: ядро" });
    region.focus();
    expect(region).toHaveAttribute("aria-pressed", "true");
    await user.keyboard("{ArrowRight}{Shift>}{ArrowDown}{/Shift}");

    await user.click(screen.getByRole("button", { name: "Добавить область" }));
    await user.type(screen.getByLabelText("Подпись 2"), "мембрана");
    screen.getByRole("button", { name: "Область 2: мембрана" }).focus();
    await user.keyboard("{Delete}");
    expect(screen.queryByLabelText("Подпись 2")).not.toBeInTheDocument();

    const masks = within(preview()).getAllByRole("list", { name: /подписи/i });
    expect(masks.map((m) => m.textContent)).toEqual(["1", "ядро"]);
    await expectAccessible(container);

    await user.click(screen.getByRole("button", { name: /^Сохранить(?! и)/ }));
    await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" });
    const saved = (await backend.listExercises(21)).at(-1)?.exercise;
    expect(saved).toEqual({
      kind: "image_occlusion",
      image: expect.stringMatching(/^[0-9a-f]{64}\.png$/),
      regions: [{ x: 0.11, y: 0.1, width: 0.2, height: 0.21, label: "ядро" }],
    });
  });

  it("takes a dropped picture and replaces it", async () => {
    const { user } = renderApp({ route: NEW });
    await user.click(await screen.findByRole("radio", { name: /^Схема/ }));
    const zone = screen.getByText("Перетащите сюда рисунок или схему").parentElement as HTMLElement;
    const files = [pngFile()];
    fireEvent.dragOver(zone, { dataTransfer: { types: ["Files"], files } });
    fireEvent.drop(zone, { dataTransfer: { types: ["Files"], files } });
    const first = (await screen.findByRole("img", { name: "Схема упражнения" })).getAttribute(
      "src",
    );
    await user.upload(
      screen.getByLabelText("Заменить картинку"),
      pngFile("b.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9])),
    );
    await waitFor(() =>
      expect(screen.getByRole("img", { name: "Схема упражнения" }).getAttribute("src")).not.toBe(
        first,
      ),
    );
  });

  it("says when a file is not a picture it can use", async () => {
    const { user } = renderApp({ route: NEW });
    await user.click(await screen.findByRole("radio", { name: /^Схема/ }));
    await user.upload(
      screen.getByLabelText("Выбрать картинку"),
      pngFile("fake.png", new TextEncoder().encode("not a png")),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Эту картинку не добавить: подойдут PNG, JPEG, WebP или GIF до 10 МБ.",
    );
  });

  it("says when a picture could not be stored", async () => {
    const failing: Backend = {
      ...createMemoryBackend(sampleLibrary),
      addMedia: () => Promise.reject(new Error("disk")),
    };
    const { user } = renderApp({ backend: failing, route: NEW });
    await user.click(await screen.findByRole("radio", { name: /^Схема/ }));
    await user.upload(screen.getByLabelText("Выбрать картинку"), pngFile());
    expect(
      await screen.findByText("Не удалось добавить картинку. Попробуйте ещё раз."),
    ).toBeInTheDocument();
  });

  it("puts a pasted picture into the field under the caret", async () => {
    const { user } = renderApp({ route: NEW });
    const front = await screen.findByLabelText("Вопрос");
    await user.type(front, "Что это?");
    fireEvent.paste(front, { clipboardData: { files: [pngFile("image.png")] } });
    await waitFor(() =>
      expect((front as HTMLTextAreaElement).value).toMatch(
        /^Что это\? !\[\]\(media:[0-9a-f]{64}\.png\)$/,
      ),
    );
    expect(preview().querySelector("img.picture")).not.toBeNull();

    const back = screen.getByLabelText("Ответ");
    fireEvent.dragOver(back, { dataTransfer: { types: ["Files"], files: [] } });
    fireEvent.drop(back, { dataTransfer: { types: ["Files"], files: [pngFile("Сердце.png")] } });
    await waitFor(() =>
      expect((back as HTMLTextAreaElement).value).toMatch(/^!\[Сердце\]\(media:/),
    );

    // Not a Markdown field: the tag input keeps the browser's own behaviour.
    const tags = screen.getByLabelText("Теги");
    expect(fireEvent.paste(tags, { clipboardData: { files: [pngFile()] } })).toBe(true);
  });

  it("asks before leaving with unsaved input", async () => {
    const { user } = renderApp({ route: NEW });
    const question = await screen.findByLabelText("Вопрос");
    await user.type(question, "Что такое АТФ?");
    await user.click(screen.getByRole("button", { name: "Статистика" }));
    const dialog = screen.getByRole("dialog", { name: "Уйти без сохранения?" });
    // The dialog focuses its first button, so Enter must not throw the text away.
    expect(within(dialog).getAllByRole("button")[0]).toHaveTextContent("Остаться");
    await user.click(within(dialog).getByRole("button", { name: "Остаться" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(question).toHaveValue("Что такое АТФ?");

    await user.click(screen.getByRole("button", { name: "Отмена" }));
    await user.click(screen.getByRole("button", { name: "Не сохранять" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" }),
    ).toBeInTheDocument();
    // The question was about that exercise only.
    await user.click(screen.getByRole("button", { name: "Статистика" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not ask when there is nothing to lose", async () => {
    const { user } = renderApp({ route: NEW });
    await user.click(await screen.findByRole("radio", { name: /Выбор/ }));
    await user.click(screen.getByRole("button", { name: "Отмена" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Цикл Кребса" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks only about changes made since opening or saving", async () => {
    const { user, backend } = renderApp({ route: NEW });
    await user.type(await screen.findByLabelText("Вопрос"), "Первый");
    await user.type(screen.getByLabelText("Ответ"), "Да");
    await user.type(screen.getByLabelText("Теги"), "атф{Enter}");
    await user.click(screen.getByRole("button", { name: "Сохранить и добавить ещё" }));
    await screen.findByText(/Сохранено/);
    await user.click(screen.getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: /^Первый/ }));
    const question = await screen.findByLabelText("Вопрос");
    await user.type(question, "!");
    await user.click(screen.getByRole("button", { name: "Отмена" }));
    await user.click(screen.getByRole("button", { name: "Остаться" }));
    await user.type(question, "{Backspace}");
    await user.click(screen.getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect((await backend.listExercises(21)).at(-1)?.exercise).toMatchObject({ front: "Первый" });
  });
});
