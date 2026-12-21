/**
 * Reading packs in the browser, for the in-memory backend. A loose mirror
 * of `engram-core::pack` and `engram-service::packs`: JSON packs and CSV
 * tables only; `.engram` zips and Anki decks need the desktop app.
 */
import { ApiError } from "./api";
import type { Exercise, ExerciseKind, ImportPreview, PackIssue, PreviewDeck } from "./bindings";

export interface ReadDeck {
  name: string;
  exercises: { exercise: Exercise; tags: string[] }[];
  rejected: number;
  decks: ReadDeck[];
}

export interface ReadPack {
  title: string;
  description: string | null;
  decks: ReadDeck[];
  issues: PackIssue[];
}

const KINDS: readonly ExerciseKind[] = [
  "flashcard",
  "true_false",
  "multiple_choice",
  "matching",
  "ordering",
  "categorize",
  "cloze",
  "image_occlusion",
  "type_in",
  "free_recall",
];

const REQUIRED: Record<ExerciseKind, string[]> = {
  flashcard: ["front", "back"],
  cloze: ["text"],
  multiple_choice: ["prompt", "options"],
  true_false: ["statement", "answer"],
  type_in: ["prompt", "answers"],
  ordering: ["prompt", "items"],
  matching: ["prompt", "pairs"],
  categorize: ["prompt", "categories"],
  image_occlusion: ["image", "regions"],
  free_recall: ["prompt", "reference"],
};

const bad = (message: string): never => {
  throw new ApiError({ kind: "bad_pack", message, issues: [] });
};

/**
 * The JSON object in what an AI wrote: in a code fence, or between braces.
 * Only a fence that starts a line counts: JSON strings cannot hold a raw line
 * break, so such a fence is never part of an exercise's own text.
 */
function jsonPart(text: string): string {
  const t = text.replace(/^\uFEFF/, "").trim();
  const fence = /(?:^|\n)[^\S\n]*```[^\n]*\n([\s\S]*?)\n[^\S\n]*```/.exec(t);
  if (fence?.[1] !== undefined) return fence[1].trim();
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  return a >= 0 && a < b ? t.slice(a, b + 1) : t;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function exerciseIssues(value: unknown): { path: string; message: string }[] {
  if (!isObject(value)) return [{ path: "", message: "упражнение должно быть объектом" }];
  const kind = value.kind;
  if (typeof kind !== "string")
    return [{ path: "", message: "нет поля «kind» с типом упражнения" }];
  if (!KINDS.includes(kind as ExerciseKind)) {
    return [{ path: "", message: `неизвестный тип «${kind}»; возможны: ${KINDS.join(", ")}` }];
  }
  return REQUIRED[kind as ExerciseKind].flatMap((field) => {
    const v = value[field];
    if (v === undefined) return [{ path: "", message: `нет поля «${field}»` }];
    if (typeof v === "string" && v.trim() === "")
      return [{ path: field, message: "не должно быть пустым" }];
    if (Array.isArray(v) && v.length === 0) return [{ path: field, message: "список пуст" }];
    return [];
  });
}

function readDeck(value: unknown, path: string[], n: number, issues: PackIssue[]): ReadDeck | null {
  const where = path.length ? path.join(" › ") : "Пакет";
  const name = isObject(value) && typeof value.name === "string" ? value.name.trim() : "";
  if (!isObject(value) || !name) {
    issues.push({ at: `${where}, тема ${n}`, path: "name", message: "у темы нет названия" });
    return null;
  }
  const here = [...path, name];
  const deck: ReadDeck = { name, exercises: [], rejected: 0, decks: [] };
  const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
  list(value.exercises).forEach((raw, i) => {
    const found = exerciseIssues(raw);
    if (found.length) {
      deck.rejected += 1;
      const at = `${here.join(" › ")}, упражнение ${i + 1}`;
      issues.push(...found.map((f) => ({ at, ...f })));
      return;
    }
    const { tags, ...exercise } = raw as Record<string, unknown>;
    deck.exercises.push({
      exercise: exercise as unknown as Exercise,
      tags: Array.isArray(tags) ? tags.filter((t): t is string => typeof t === "string") : [],
    });
  });
  list(value.decks).forEach((d, i) => {
    const child = readDeck(d, here, i + 1, issues);
    if (child) deck.decks.push(child);
  });
  return deck;
}

export function readPackText(text: string): ReadPack {
  let value: unknown;
  try {
    value = JSON.parse(jsonPart(text));
  } catch (error) {
    return bad(`это не JSON: ${(error as Error).message}`);
  }
  if (!isObject(value)) return bad("пакет должен быть объектом JSON с полями «title» и «decks»");
  if (value.format !== undefined && value.format !== "engram-pack") {
    return bad(`это не пакет engram: format = «${String(value.format)}», а нужно «engram-pack»`);
  }
  if (typeof value.version === "number" && value.version > 1) {
    return bad(
      `пакет записан более новой версией Engram (формат ${value.version}); обновите приложение`,
    );
  }
  if (!Array.isArray(value.decks) || value.decks.length === 0) {
    return bad("в пакете нет тем: нужен непустой список «decks»");
  }
  const issues: PackIssue[] = [];
  const decks = value.decks
    .map((d, i) => readDeck(d, [], i + 1, issues))
    .filter((d): d is ReadDeck => d !== null);
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    title: str(value.title) ?? "Без названия",
    description: str(value.description),
    decks,
    issues,
  };
}

export function readCsvText(text: string, title: string): ReadPack {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const first = lines[0] ?? "";
  const delimiter = ["\t", ";", ","].reduce((best, d) =>
    first.split(d).length > first.split(best).length ? d : best,
  );
  const deck: ReadDeck = { name: title, exercises: [], rejected: 0, decks: [] };
  const issues: PackIssue[] = [];
  lines.forEach((line, i) => {
    const [front = "", back = "", tags = ""] = line.split(delimiter).map((c) => c.trim());
    if (!line.trim()) return;
    if (i === 0 && ["front", "question", "вопрос", "термин", "term"].includes(front.toLowerCase()))
      return;
    if (!front || !back) {
      deck.rejected += 1;
      issues.push({
        at: `${title}, строка ${i + 1}`,
        path: front ? "2 столбец" : "1 столбец",
        message: "не должно быть пустым",
      });
      return;
    }
    deck.exercises.push({
      exercise: { kind: "flashcard", front, back, reversible: false },
      tags: tags
        .split(/[\s,]+/)
        .map((t) => t.replace(/^#/, ""))
        .filter(Boolean),
    });
  });
  if (!deck.exercises.length && !issues.length)
    bad("в таблице нет строк: нужны столбцы «вопрос» и «ответ»");
  return { title, description: null, decks: [deck], issues };
}

export function previewOf(pack: ReadPack): ImportPreview {
  const deck = (d: ReadDeck): PreviewDeck => ({
    name: d.name,
    exercises: d.exercises.length,
    rejected: d.rejected,
    decks: d.decks.map(deck),
  });
  const sum = (ds: ReadDeck[], f: (d: ReadDeck) => number): number =>
    ds.reduce((n, d) => n + f(d) + sum(d.decks, f), 0);
  return {
    title: pack.title,
    description: pack.description,
    decks: pack.decks.map(deck),
    exercises: sum(pack.decks, (d) => d.exercises.length),
    rejected: sum(pack.decks, (d) => d.rejected),
    pictures: 0,
    issues: pack.issues,
  };
}
