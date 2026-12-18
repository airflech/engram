import { ApiError } from "../../lib/api";

/** What to tell the learner when saving a name failed. */
export function nameError(error: unknown, what: "space" | "deck"): string {
  if (error instanceof ApiError) {
    if (error.kind === "duplicate") {
      return what === "space"
        ? "Пространство с таким названием уже есть"
        : "Здесь уже есть тема с таким названием";
    }
    if (error.kind === "invalid") return "Название не может быть пустым";
    if (error.kind === "not_found") return "Её уже удалили. Обновите список";
  }
  return "Не удалось сохранить. Попробуйте ещё раз";
}

/** Generic failure of a change in the library. */
export function actionError(error: unknown): string {
  if (error instanceof ApiError && error.kind === "not_found")
    return "Этого уже нет: список обновлён";
  if (error instanceof ApiError && error.kind === "invalid")
    return "Так переместить нельзя: тема не может оказаться внутри самой себя";
  if (error instanceof ApiError && error.kind === "duplicate")
    return "Там уже есть тема с таким названием";
  return "Не удалось выполнить действие. Попробуйте ещё раз";
}
