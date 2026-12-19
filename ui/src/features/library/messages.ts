import { t } from "../../i18n";
import { ApiError } from "../../lib/api";

/** What to tell the learner when saving a name failed. */
export function nameError(error: unknown, what: "space" | "deck"): string {
  const e = t().errors;
  if (error instanceof ApiError) {
    if (error.kind === "duplicate") return what === "space" ? e.spaceExists : e.topicExists;
    if (error.kind === "invalid") return e.emptyName;
    if (error.kind === "not_found") return e.alreadyDeleted;
  }
  return e.saveFailed;
}

/** Generic failure of a change in the library. */
export function actionError(error: unknown): string {
  const e = t().errors;
  if (error instanceof ApiError && error.kind === "not_found") return e.gone;
  if (error instanceof ApiError && error.kind === "invalid") return e.cycle;
  if (error instanceof ApiError && error.kind === "duplicate") return e.targetHasName;
  return e.actionFailed;
}
