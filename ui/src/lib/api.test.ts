import { beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);

import { api, ApiError, getAppInfo, startOfDay } from "./api";
import type { Exercise } from "./bindings";

beforeEach(() => {
  core.invoke.mockReset();
  core.isTauri.mockReset();
});

describe("getAppInfo", () => {
  it("returns null outside the desktop shell without calling the backend", async () => {
    core.isTauri.mockReturnValue(false);
    await expect(getAppInfo()).resolves.toBeNull();
    expect(core.invoke).not.toHaveBeenCalled();
  });

  it("calls the app_info command inside the desktop shell", async () => {
    const info = { version: "0.1.0", schemaVersion: 2, spaces: 0 };
    core.isTauri.mockReturnValue(true);
    core.invoke.mockResolvedValue(info);
    await expect(getAppInfo()).resolves.toEqual(info);
    expect(core.invoke).toHaveBeenCalledWith("app_info", undefined);
  });
});

describe("startOfDay", () => {
  it("is local midnight of the given day", () => {
    const start = new Date(startOfDay(new Date(2026, 11, 18, 21, 30)));
    expect([
      start.getFullYear(),
      start.getMonth(),
      start.getDate(),
      start.getHours(),
      start.getMinutes(),
    ]).toEqual([2026, 11, 18, 0, 0]);
  });
});

describe("api", () => {
  it("passes camelCase arguments the Rust commands expect", async () => {
    core.invoke.mockResolvedValue(7);
    const exercise: Exercise = { kind: "true_false", statement: "Сердце — мышца", answer: true };
    await api.addExercise(3, exercise);
    expect(core.invoke).toHaveBeenLastCalledWith("add_exercise", { deckId: 3, exercise, tags: [] });

    await api.createDeck(1, null, "Кости");
    expect(core.invoke).toHaveBeenLastCalledWith("create_deck", {
      spaceId: 1,
      parentId: null,
      name: "Кости",
    });

    await api.answer(5, { type: "self_rated", rating: "good" }, 1234.6);
    expect(core.invoke).toHaveBeenLastCalledWith("answer", {
      id: 5,
      answer: { type: "self_rated", rating: "good" },
      durationMs: 1235,
    });

    await api.todayQueue(new Date(2026, 11, 18, 9));
    expect(core.invoke).toHaveBeenLastCalledWith("today_queue", {
      dayStart: new Date(2026, 11, 18).toISOString(),
      more: false,
    });
  });

  it("wires every command name", async () => {
    core.invoke.mockResolvedValue(null);
    const calls: [Promise<unknown>, string][] = [
      [api.todaySummary(), "today_summary"],
      [api.setPortion(20), "set_portion"],
      [api.previewIntervals(1), "preview_intervals"],
      [api.createSpace("A"), "create_space"],
      [api.renameSpace(1, "B"), "rename_space"],
      [api.deleteSpace(1), "delete_space"],
      [api.renameDeck(1, "B"), "rename_deck"],
      [api.moveDeck(1, null), "move_deck"],
      [api.deleteDeck(1), "delete_deck"],
      [api.listExercises(1), "list_exercises"],
      [api.getExercise(1), "get_exercise"],
      [api.updateExercise(1, { kind: "cloze", text: "{{a}}" }), "update_exercise"],
      [api.moveExercise(1, 2), "move_exercise"],
      [api.deleteExercise(1), "delete_exercise"],
      [api.setTags(1, ["x"]), "set_tags"],
      [api.listTags(), "list_tags"],
      [api.readImportText("{}"), "read_import_text"],
      [api.importPending({ type: "space", id: 1 }), "import_pending"],
      [api.exportPack({ type: "deck", id: 1 }), "export_pack"],
      [api.outsideChanges(), "outside_changes"],
      [api.mcpAccess(), "mcp_access"],
      [api.setMcpAccess({ enabled: true, reviewFirst: false, topics: null }), "set_mcp_access"],
      [api.mcpConnection(), "mcp_connection"],
      [api.mcpBatches(), "mcp_batches"],
      [api.previewMcpUndo(1), "preview_mcp_undo"],
      [api.undoMcpBatch(1, false), "undo_mcp_batch"],
      [api.mcpWaiting(), "mcp_waiting"],
      [api.acceptMcpBatch(1, [2]), "accept_mcp_batch"],
      [api.discardMcpBatch(1), "discard_mcp_batch"],
    ];
    await Promise.all(calls.map(([p]) => p));
    expect(core.invoke.mock.calls.map((c) => c[0])).toEqual(calls.map(([, name]) => name));
  });

  it("sends a file to import as raw bytes with its name in a header", async () => {
    core.invoke.mockResolvedValue(null);
    await api.readImport(new File(["a;b"], "Слова 1.csv"));
    const [name, body, options] = core.invoke.mock.lastCall ?? [];
    expect(name).toBe("read_import");
    expect(Array.from(body as Uint8Array)).toEqual([97, 59, 98]);
    expect(options).toEqual({
      headers: { "x-file-name": "%D0%A1%D0%BB%D0%BE%D0%B2%D0%B0%201.csv" },
    });
  });

  it("turns backend errors into ApiError with kind and issues", async () => {
    const issues = [{ path: "statement", message: "не должно быть пустым" }];
    core.invoke.mockRejectedValue({ kind: "invalid_exercise", message: "invalid", issues });
    const error = await api
      .addExercise(1, { kind: "true_false", statement: "", answer: true })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: "invalid_exercise", issues, name: "ApiError" });
  });

  it("wraps unexpected failures as internal errors", async () => {
    core.invoke.mockRejectedValue("IPC down");
    await expect(api.listTags()).rejects.toMatchObject({ kind: "internal", message: "IPC down" });
  });
});
