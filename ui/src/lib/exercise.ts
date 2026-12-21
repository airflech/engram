import { blanked } from "./cloze";
import type { Content, ExerciseKind } from "./bindings";
import { t } from "../i18n";

/** One line that names an exercise in lists without giving the answer away. */
export function previewText(content: Content): string {
  switch (content.kind) {
    case "flashcard":
      return content.front;
    case "cloze":
      return blanked(content.text);
    case "true_false":
      return content.statement;
    case "image_occlusion":
      return t().occlusionPrompt;
    default:
      return content.prompt;
  }
}

/** Every word of an exercise, for searching: no field names, pictures' file names or markup of JSON. */
export function searchText(value: unknown): string {
  if (typeof value === "string") return value.replace(/\(media:[^)]*\)/g, "");
  if (Array.isArray(value)) return value.map(searchText).join("\n");
  if (value === null || typeof value !== "object") return "";
  return Object.entries(value)
    .flatMap(([key, x]) => (key === "kind" || key === "image" ? [] : [searchText(x)]))
    .join("\n");
}

export interface KindInfo {
  kind: ExerciseKind;
  label: string;
  description: string;
  /** Kinds that need features not built yet are listed but not offered. */
  available: boolean;
}

/** Label and description in the current language, read when shown. */
const info = (kind: ExerciseKind): KindInfo => ({
  kind,
  get label() {
    return t().kinds[kind][0] ?? kind;
  },
  get description() {
    return t().kinds[kind][1] ?? "";
  },
  available: true,
});

export const KINDS: readonly KindInfo[] = [
  info("flashcard"),
  info("cloze"),
  info("multiple_choice"),
  info("true_false"),
  info("type_in"),
  info("ordering"),
  info("matching"),
  info("categorize"),
  info("free_recall"),
  info("image_occlusion"),
];

export const kindLabel = (kind: ExerciseKind) => KINDS.find((k) => k.kind === kind)?.label ?? kind;
