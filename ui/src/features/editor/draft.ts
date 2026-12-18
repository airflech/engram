import type { Content, Exercise, ExerciseKind, Issue } from "../../lib/bindings";

/** An empty exercise of a kind, with the rows a learner expects to fill in. */
export function blankContent(kind: ExerciseKind): Content {
  switch (kind) {
    case "flashcard":
      return { kind, front: "", back: "", reversible: false };
    case "cloze":
      return { kind, text: "" };
    case "multiple_choice":
      return { kind, prompt: "", options: [0, 1, 2].map((i) => ({ text: "", correct: i === 0 })) };
    case "true_false":
      return { kind, statement: "", answer: true };
    case "type_in":
      return { kind, prompt: "", answers: [""] };
    case "ordering":
      return { kind, prompt: "", items: ["", "", ""] };
    case "matching":
      return { kind, prompt: "", pairs: [0, 1, 2].map(() => ({ left: "", right: "" })) };
    case "categorize":
      return { kind, prompt: "", categories: [0, 1].map(() => ({ name: "", items: [""] })) };
    case "image_occlusion":
      return { kind, image: "", regions: [] };
    case "free_recall":
      return { kind, prompt: "", reference: "" };
  }
}

/** The question text of any kind: what carries over when the kind changes. */
export function questionOf(content: Content): string {
  switch (content.kind) {
    case "flashcard":
      return content.front;
    case "cloze":
      return content.text;
    case "true_false":
      return content.statement;
    case "image_occlusion":
      return "";
    default:
      return content.prompt;
  }
}

function withQuestion(content: Content, question: string): Content {
  switch (content.kind) {
    case "flashcard":
      return { ...content, front: question };
    case "cloze":
      return { ...content, text: question };
    case "true_false":
      return { ...content, statement: question };
    case "image_occlusion":
      return content;
    default:
      return { ...content, prompt: question };
  }
}

/** Switch kind, keeping the question so the learner doesn't retype it. */
export function switchKind(content: Content, kind: ExerciseKind): Content {
  if (content.kind === kind) return content;
  return withQuestion(blankContent(kind), questionOf(content));
}

const filled = (s: string) => s.trim() !== "";

/**
 * Drop rows the learner left completely empty, so a spare blank option is
 * not an error. Done before saving; issue paths then match what is shown.
 */
export function withoutEmptyRows(content: Content): Content {
  switch (content.kind) {
    case "multiple_choice":
      return { ...content, options: content.options.filter((o) => filled(o.text) || o.correct) };
    case "type_in":
      return { ...content, answers: content.answers.filter(filled) };
    case "ordering":
      return { ...content, items: content.items.filter(filled) };
    case "matching":
      return { ...content, pairs: content.pairs.filter((p) => filled(p.left) || filled(p.right)) };
    case "categorize":
      return {
        ...content,
        categories: content.categories
          .map((c) => ({ ...c, items: c.items.filter(filled) }))
          .filter((c) => filled(c.name) || c.items.length > 0),
      };
    default:
      return content;
  }
}

/** Optional texts are sent only when written. */
export function toExercise(content: Content, hint: string, explanation: string): Exercise {
  return {
    ...content,
    ...(filled(hint) && { hint: hint.trim() }),
    ...(filled(explanation) && { explanation: explanation.trim() }),
  };
}

export function contentOf(exercise: Exercise): Content {
  const content: Record<string, unknown> = { ...exercise };
  delete content.hint;
  delete content.explanation;
  return content as Content;
}

/** Issues keyed by field path, e.g. `options[2].text`; several on one field are joined. */
export function issuesByPath(issues: readonly Issue[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { path, message } of issues)
    out[path] = out[path] ? `${out[path]}; ${message}` : message;
  return out;
}

/** Move an item within a list, for reordering rows. */
export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}
