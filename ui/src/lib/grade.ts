import type { Confidence, Content, Outcome, Rating, Response, Verdict } from "./bindings";
import { parseCloze } from "./cloze";

/**
 * Answer checking as in engram-core (`answer.rs`, `grade.rs`). The desktop
 * app grades in Rust; this copy serves the in-memory backend and marks
 * which cloze gaps were right on the result screen.
 */
export function normalize(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-̅̇-ͯ]/g, "")
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function levenshtein(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (x[i - 1] === y[j - 1] ? 0 : 1),
      );
    }
    prev = row;
  }
  return prev[y.length] ?? 0;
}

const tolerance = (expected: string) => {
  const len = [...expected].length;
  return len < 5 ? 0 : Math.max(1, Math.floor(len / 6));
};

/** A typed answer against the accepted ones. */
export function gradeText(given: string, accepted: readonly string[]): Verdict {
  const g = normalize(given);
  if (!g) return "incorrect";
  let best: Verdict = "incorrect";
  for (const raw of accepted) {
    const e = normalize(raw);
    if (!e) continue;
    if (g === e) return "correct";
    if (levenshtein(g, e) <= tolerance(e)) best = "almost_correct";
  }
  return best;
}

function combine(parts: Verdict[]): Outcome {
  const correct = parts.filter((v) => v !== "incorrect").length;
  const verdict: Verdict =
    !parts.length || parts.includes("incorrect")
      ? "incorrect"
      : parts.includes("almost_correct")
        ? "almost_correct"
        : "correct";
  return { verdict, correct, total: parts.length };
}

const single = (ok: boolean): Outcome => ({
  verdict: ok ? "correct" : "incorrect",
  correct: ok ? 1 : 0,
  total: 1,
});

function flags(ok: boolean[]): Outcome {
  const correct = ok.filter(Boolean).length;
  return {
    verdict: ok.length > 0 && correct === ok.length ? "correct" : "incorrect",
    correct,
    total: ok.length,
  };
}

/** Grade a response; null for self-rated kinds or a response of another kind. */
export function grade(content: Content, response: Response): Outcome | null {
  if (content.kind === "cloze" && response.kind === "cloze") {
    const gaps = parseCloze(content.text).flatMap((s) => (s.type === "gap" ? [s.answer] : []));
    return combine(gaps.map((g, i) => gradeText(response.answers[i] ?? "", [g])));
  }
  if (content.kind === "multiple_choice" && response.kind === "multiple_choice") {
    const right = content.options.flatMap((o, i) => (o.correct ? [i] : []));
    const picked = [...new Set(response.selected)].sort((a, b) => a - b);
    return single(right.length === picked.length && right.every((r, i) => r === picked[i]));
  }
  if (content.kind === "true_false" && response.kind === "true_false")
    return single(content.answer === response.answer);
  if (content.kind === "type_in" && response.kind === "type_in")
    return combine([gradeText(response.answer, content.answers)]);
  if (content.kind === "ordering" && response.kind === "ordering")
    return flags(content.items.map((_, i) => response.order[i] === i));
  if (content.kind === "matching" && response.kind === "matching")
    return flags(content.pairs.map((_, i) => response.chosen[i] === i));
  if (content.kind === "categorize" && response.kind === "categorize") {
    const expected = content.categories.flatMap((c, ci) => c.items.map(() => ci));
    return flags(expected.map((c, i) => response.placement[i] === c));
  }
  return null;
}

/** The scheduler grade for an automatic verdict and the confidence given first. */
export function ratingFor(verdict: Verdict, confidence: Confidence | null): Rating {
  if (verdict === "incorrect") return "again";
  if (verdict === "almost_correct" || confidence === "guess") return "hard";
  return confidence === "sure" ? "easy" : "good";
}
