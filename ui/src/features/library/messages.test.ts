import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import type { ErrorKind } from "../../lib/bindings";
import { actionError, nameError } from "./messages";

const err = (kind: ErrorKind) => new ApiError({ kind, message: "", issues: [] });

describe("messages", () => {
  it("words name errors for the learner", () => {
    expect(nameError(err("duplicate"), "space")).toBe("Пространство с таким названием уже есть");
    expect(nameError(err("duplicate"), "deck")).toBe("Здесь уже есть тема с таким названием");
    expect(nameError(err("invalid"), "deck")).toBe("Название не может быть пустым");
    expect(nameError(err("not_found"), "deck")).toBe("Её уже удалили. Обновите список");
    expect(nameError(new Error("x"), "deck")).toBe("Не удалось сохранить. Попробуйте ещё раз");
  });

  it("words failed changes", () => {
    expect(actionError(err("not_found"))).toBe("Этого уже нет: список обновлён");
    expect(actionError(err("invalid"))).toMatch(/внутри самой себя/);
    expect(actionError(err("duplicate"))).toBe("Там уже есть тема с таким названием");
    expect(actionError("x")).toBe("Не удалось выполнить действие. Попробуйте ещё раз");
  });
});
