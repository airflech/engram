import { t } from "../../i18n";
import { ApiError } from "../../lib/api";

/** Kinds whose message is the service's own words, worth showing. */
const QUOTED = ["ai_key", "ai_not_found", "ai_limit", "ai_service"];

/** What went wrong with the AI and what to do, in the learner's words. */
export function aiProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return t().ai.failed;
  const texts: Partial<Record<string, string>> = t().ai.errors;
  const text = texts[error.kind];
  if (!text) return t().ai.failed;
  return QUOTED.includes(error.kind) && error.message
    ? `${text} ${t().ai.answered(error.message)}`
    : text;
}
