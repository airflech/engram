import type {
  AnswerResult,
  ExerciseId,
  Outcome,
  QueueCard,
  Rating,
  Category,
} from "../../lib/bindings";

/** An exercise that comes back sooner than this is shown again in the same session. */
export const AGAIN_WITHIN_MS = 20 * 60 * 1000;
/** How many times one exercise may be shown in a session. */
export const MAX_SHOWINGS = 3;

export interface Answered {
  id: ExerciseId;
  rating: Rating;
  outcome: Outcome | null;
  durationMs: number;
  /** Shown again later in this session. */
  again: boolean;
}

export interface Session {
  /** Cards in the order they are shown; the current one is at `position`. */
  cards: QueueCard[];
  position: number;
  answered: Answered[];
  /** How many answers were taken back; tells showings of one card apart. */
  undone: number;
}

export const start = (queue: readonly QueueCard[]): Session => ({
  cards: [...queue],
  position: 0,
  answered: [],
  undone: 0,
});

export const current = (s: Session): QueueCard | undefined => s.cards[s.position];
export const finished = (s: Session): boolean => s.position >= s.cards.length;

/** Record an answer; an exercise due again within minutes goes to the end of the queue. */
export function record(s: Session, result: AnswerResult, durationMs: number, now: Date): Session {
  const card = current(s);
  if (!card) return s;
  const id = card.exercise.id;
  const showings = s.cards.filter((c) => c.exercise.id === id).length;
  const again =
    new Date(result.nextDue).getTime() - now.getTime() < AGAIN_WITHIN_MS && showings < MAX_SHOWINGS;
  return {
    ...s,
    cards: again ? [...s.cards, card] : s.cards,
    answered: [
      ...s.answered,
      { id, rating: result.rating, outcome: result.outcome, durationMs, again },
    ],
  };
}

export const next = (s: Session): Session => ({ ...s, position: s.position + 1 });

/** Take back the last answer: its card is asked again, and its repeat leaves the queue. */
export function undo(s: Session): Session {
  const last = s.answered.at(-1);
  if (!last) return s;
  return {
    cards: last.again ? s.cards.slice(0, -1) : s.cards,
    // Cards are answered in order, one answer each.
    position: s.answered.length - 1,
    answered: s.answered.slice(0, -1),
    undone: s.undone + 1,
  };
}

/** Recall right after the answers given: whole when remembered, almost gone when not. */
export function recalledNow(answered: readonly Answered[]): Map<ExerciseId, number> {
  return new Map(answered.map((a) => [a.id, a.rating === "again" ? 0.05 : 1]));
}

export type Counter =
  /** Going through the exercises: the total stays put, repeats are counted apart. */
  | { phase: "first"; at: number; total: number; toRepeat: number }
  /** Every exercise was shown once; the ones that came back are left. */
  | { phase: "repeat"; left: number };

export function counter(s: Session): Counter {
  const total = new Set(s.cards.map((c) => c.exercise.id)).size;
  // Repeats go to the end of the queue, so the first `total` cards are all different.
  if (s.position < total)
    return { phase: "first", at: s.position + 1, total, toRepeat: s.cards.length - total };
  return { phase: "repeat", left: s.cards.length - s.answered.length };
}

export interface Summary {
  /** Distinct exercises answered. */
  exercises: number;
  /** Answered right the first time they came up. */
  firstTry: number;
  minutes: number;
  /** Exercises forgotten at least once, in the order they came up. */
  forgotten: ExerciseId[];
}

export function summarize(answered: readonly Answered[]): Summary {
  const first = new Map<ExerciseId, Answered>();
  const forgotten: ExerciseId[] = [];
  for (const a of answered) {
    if (!first.has(a.id)) first.set(a.id, a);
    if (a.rating === "again" && !forgotten.includes(a.id)) forgotten.push(a.id);
  }
  const ms = answered.reduce((sum, a) => sum + a.durationMs, 0);
  return {
    exercises: first.size,
    firstTry: [...first.values()].filter((a) => a.rating !== "again").length,
    minutes: Math.max(answered.length ? 1 : 0, Math.round(ms / 60_000)),
    forgotten,
  };
}

/** A stable shuffle: the same exercise shows its options in the same order within a day. */
export function shuffled<T>(items: readonly T[], seed: number): { item: T; index: number }[] {
  let t = seed >>> 0 || 1;
  const random = () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4_294_967_296;
  };
  const out = items.map((item, index) => ({ item, index }));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as (typeof out)[number], out[i] as (typeof out)[number]];
  }
  return out;
}

/** A mixed-up order of `n` items that is never already right, when it can be wrong at all. */
export function mixedOrder(n: number, seed: number): number[] {
  const order = shuffled(
    Array.from({ length: n }, (_, i) => i),
    seed,
  ).map((x) => x.item);
  if (n > 1 && order.every((x, i) => x === i)) order.push(order.shift() as number);
  return order;
}

/** Move the entry at `from` to `to`, shifting the rest. */
export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const out = [...items];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x as T);
  return out;
}

/** Every item of a grouping exercise, flattened in category order: the indexing grading uses. */
export function itemsOf(categories: readonly Category[]): { text: string; category: number }[] {
  return categories.flatMap((c, ci) => c.items.map((text) => ({ text, category: ci })));
}
