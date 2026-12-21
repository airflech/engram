import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { sampleLibrary } from "../../fixtures/library";
import { ApiError } from "../../lib/api";
import type { Backend } from "../../lib/backend";
import type { AiSetup, ErrorKind } from "../../lib/bindings";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { NOW, renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";
import { fullPrompt } from "../import/aiPrompt";
import { SERVICES } from "./services";

const CLAUDE: AiSetup = {
  service: { protocol: "claude", baseUrl: "https://api.anthropic.com/v1" },
  model: "claude-opus-5-6",
  hasKey: true,
};
const fail = (kind: ErrorKind, message = "") => new ApiError({ kind, message, issues: [] });

const show = (over: Partial<Backend> = {}, route: "generate" | "settings" = "generate") => {
  const base = createMemoryBackend(sampleLibrary, { now: NOW });
  return renderApp({ backend: { ...base, ...over }, route: { name: route } });
};
const connected = { aiSetup: () => Promise.resolve(CLAUDE) };

describe("Choosing the AI model", () => {
  it("connects a service with a key and goes on to writing", async () => {
    const aiModels = vi
      .fn<Backend["aiModels"]>()
      .mockResolvedValue(["claude-haiku-5-5", "claude-opus-5-6"]);
    const base = createMemoryBackend(sampleLibrary, { now: NOW });
    const saveAi = vi.fn(base.saveAi);
    const { user, container } = renderApp({ backend: { ...base, aiModels, saveAi } });
    await user.click(await screen.findByRole("button", { name: "Создать с ИИ" }));
    expect(await screen.findByRole("heading", { name: "Модель ИИ" })).toBeInTheDocument();
    const find = screen.getByRole("button", { name: "Показать модели" });
    expect(find).toBeDisabled();
    const key = screen.getByLabelText("Ключ API");
    expect(key).toHaveAttribute("type", "password");
    await user.type(key, " secret {Enter}");
    expect(aiModels).toHaveBeenCalledWith(CLAUDE.service, "secret");
    expect(await screen.findByRole("radio", { name: "claude-opus-5-6" })).toBeChecked();
    await expectAccessible(container);

    await user.click(screen.getByRole("button", { name: "Подключить" }));
    expect(saveAi).toHaveBeenCalledWith(CLAUDE.service, "claude-opus-5-6", "secret");
    expect(await screen.findByLabelText("Материал")).toBeInTheDocument();
    expect(screen.getByText(/отправятся на api\.anthropic\.com/)).toBeInTheDocument();
  });

  it("finds a model in a long list and takes a name that is not listed", async () => {
    const names = ["gemma", "llama-big", "llama-small"];
    const saveAi = vi.fn<Backend["saveAi"]>().mockResolvedValue(true);
    const { user } = show({ aiModels: () => Promise.resolve(names), saveAi }, "settings");
    await user.click(await screen.findByRole("radio", { name: "Ollama" }));
    expect(screen.queryByLabelText(/Ключ API/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Адрес")).toHaveValue("http://localhost:11434/v1");
    await user.click(screen.getByRole("button", { name: "Показать модели" }));
    const name = await screen.findByLabelText("Название модели");
    await user.type(name, "llama");
    const list = screen.getByRole("group", { name: "Доступные модели" });
    expect(within(list).getAllByRole("radio")).toHaveLength(2);
    await user.click(within(list).getByRole("radio", { name: "llama-small" }));
    expect(within(list).getAllByRole("radio")).toHaveLength(3);
    await user.clear(name);
    await user.type(name, "my-own");
    await user.click(screen.getByRole("button", { name: "Подключить" }));
    expect(saveAi).toHaveBeenCalledWith(
      { protocol: "open_ai", baseUrl: "http://localhost:11434/v1" },
      "my-own",
      null,
    );
  });

  it("takes any other address, with the key optional", async () => {
    const aiModels = vi.fn<Backend["aiModels"]>().mockResolvedValue([]);
    const { user } = show({ aiModels }, "settings");
    await user.click(await screen.findByRole("radio", { name: "Другой" }));
    expect(screen.getByRole("button", { name: "Показать модели" })).toBeDisabled();
    await user.type(screen.getByLabelText("Адрес"), "https://ai.example/v1");
    await user.click(screen.getByRole("button", { name: "Показать модели" }));
    expect(aiModels).toHaveBeenCalledWith(
      { protocol: "open_ai", baseUrl: "https://ai.example/v1" },
      null,
    );
    expect(await screen.findByText(/не назвал ни одной модели/)).toBeInTheDocument();
  });

  it("shows the connected model, reuses its key and disconnects", async () => {
    const forgetAi = vi.fn<Backend["forgetAi"]>().mockResolvedValue(null);
    const { user } = show({ ...connected, forgetAi }, "settings");
    expect(await screen.findByText("Подключено: claude-opus-5-6, Claude.")).toBeInTheDocument();
    expect(screen.getByLabelText("Ключ API")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Показать модели" })).toBeEnabled();
    await user.click(screen.getByRole("radio", { name: "ChatGPT" }));
    expect(screen.getByRole("button", { name: "Показать модели" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Отключить" }));
    expect(forgetAi).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText(/^Подключено/)).not.toBeInTheDocument());
  });

  it("says so when the key is wrong or cannot be kept", async () => {
    const aiModels = vi
      .fn<Backend["aiModels"]>()
      .mockRejectedValueOnce(fail("ai_key", "invalid x-api-key"))
      .mockResolvedValue(["m"]);
    const { user } = show({ aiModels, saveAi: () => Promise.resolve(false) }, "settings");
    await user.type(await screen.findByLabelText("Ключ API"), "k{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Сервис не принял ключ. Проверьте его или создайте новый. Ответ сервиса: invalid x-api-key",
    );
    await user.click(screen.getByRole("button", { name: "Показать модели" }));
    await user.click(await screen.findByRole("button", { name: "Подключить" }));
    expect(await screen.findByText(/Система не дала сохранить ключ/)).toBeInTheDocument();
  });
});

describe("Creating with AI", () => {
  it("shows progress, then the exercises to check and add", async () => {
    const base = createMemoryBackend(sampleLibrary, { now: NOW });
    let report: (n: number) => void = () => {};
    let finish: () => void = () => {};
    const aiGenerate = vi.fn<Backend["aiGenerate"]>(async (prompt, onProgress) => {
      report = onProgress;
      await new Promise<void>((resolve) => (finish = resolve));
      return base.aiGenerate(prompt, () => {});
    });
    const { user, container } = renderApp({
      backend: { ...base, ...connected, aiGenerate },
      route: { name: "generate" },
    });
    const run = await screen.findByRole("button", { name: "Составить упражнения" });
    await user.click(run);
    expect(screen.getByRole("alert")).toHaveTextContent("Назовите тему или вставьте материал");
    expect(aiGenerate).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Тема"), "Память");
    fireEvent.change(screen.getByLabelText("Упражнений"), { target: { value: "3" } });
    await expectAccessible(container);
    await user.click(run);
    expect(await screen.findByText(/читает материал/)).toBeInTheDocument();
    act(() => report(2));
    expect(screen.getByText("Готово 2 из 3")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    finish();
    await user.click(await screen.findByRole("button", { name: "Импортировать 3 упражнения" }));
    expect(
      await screen.findByRole("heading", { name: "Добавлено 3 упражнения" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Составить ещё" }));
    expect(screen.getByLabelText("Тема")).toHaveValue("Память");
  });

  it("stops on request and keeps what was typed", async () => {
    let reject: (e: Error) => void = () => {};
    const aiStop = vi.fn<Backend["aiStop"]>(() => {
      reject(fail("stopped"));
      return Promise.resolve(null);
    });
    const { user } = show({
      ...connected,
      aiStop,
      aiGenerate: () => new Promise((_, no) => (reject = no)),
    });
    await user.type(await screen.findByLabelText("Материал"), "Конспект");
    await user.click(screen.getByRole("button", { name: "Составить упражнения" }));
    await user.click(await screen.findByRole("button", { name: "Остановить" }));
    expect(await screen.findByLabelText("Материал")).toHaveValue("Конспект");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Leaving the page stops the request too.
    await user.click(screen.getByRole("button", { name: "Составить упражнения" }));
    const before = aiStop.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Импорт" }));
    await waitFor(() => expect(aiStop.mock.calls.length).toBeGreaterThan(before));
  });

  it.each<[ErrorKind, RegExp]>([
    ["bad_pack", /не в том формате/],
    ["ai_cut_off", /Ответ оборвался/],
    ["ai_unreachable", /Сервис не отвечает/],
    ["internal", /Не получилось/],
  ])("explains %s", async (kind, text) => {
    const { user } = show({ ...connected, aiGenerate: () => Promise.reject(fail(kind, "x")) });
    await user.type(await screen.findByLabelText("Тема"), "Клетка{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.getByLabelText("Тема")).toHaveValue("Клетка");
  });
});

describe("The request", () => {
  it("leaves nothing to fill in and takes text literally", () => {
    const whole = fullPrompt("Цена $& $1", 12, "Факт [ТЕМА]");
    expect(whole).toContain("Тема: Цена $& $1\nСколько упражнений: 12\nМатериал:\nФакт [ТЕМА]\n");
    const bare = fullPrompt(" ", 5, " ");
    expect(bare).toContain("Тема: определи по материалу");
    expect(bare).not.toMatch(/\[(ТЕМА|КОЛИЧЕСТВО|МАТЕРИАЛ)/);
  });

  it("has a unique address for every known service", () => {
    expect(new Set(SERVICES.map((x) => x.baseUrl)).size).toBe(SERVICES.length);
  });
});
