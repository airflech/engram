import { describe, expect, it } from "vitest";
import type { AnswerResult, QueueCard } from "../../lib/bindings";
import {
  counter,
  current,
  undo,
  finished,
  itemsOf,
  mixedOrder,
  moved,
  next,
  record,
  shuffled,
  start,
  summarize,
} from "./session";

const now = new Date(2026, 11, 18, 9);
const card = (id: number): QueueCard => ({
  exercise: {
    id,
    deckId: 1,
    exercise: { kind: "true_false", statement: `${id}`, answer: true },
    tags: [],
    createdAt: now.toISOString(),
  },
  retrievability: null,
});
const result = (rating: AnswerResult["rating"], seconds: number): AnswerResult => ({
  outcome: null,
  rating,
  nextDue: new Date(now.getTime() + seconds * 1000).toISOString(),
});

describe("session", () => {
  it("walks the queue and brings back what is due again within minutes", () => {
    let s = start([card(1), card(2)]);
    expect(current(s)?.exercise.id).toBe(1);
    s = next(record(s, result("again", 60), 4000, now));
    expect(s.cards.map((c) => c.exercise.id)).toEqual([1, 2, 1]);
    s = next(record(s, result("good", 86_400), 3000, now));
    expect(s.cards).toHaveLength(3);
    s = next(record(s, result("good", 600), 2000, now));
    expect(s.cards).toHaveLength(4);
    s = next(record(s, result("again", 60), 2000, now));
    // Shown three times already: not again.
    expect(s.cards).toHaveLength(4);
    expect(finished(s)).toBe(true);
    expect(record(s, result("good", 1), 1, now)).toBe(s);
  });

  it("keeps the total still and counts repeats apart", () => {
    const back = result("good", 600);
    let s = start([card(1), card(2)]);
    expect(counter(s)).toEqual({ phase: "first", at: 1, total: 2, toRepeat: 0 });
    s = record(s, back, 1, now);
    expect(counter(s)).toEqual({ phase: "first", at: 1, total: 2, toRepeat: 1 });
    s = next(s);
    expect(counter(s)).toEqual({ phase: "first", at: 2, total: 2, toRepeat: 1 });
    s = next(record(s, back, 1, now));
    expect(counter(s)).toEqual({ phase: "repeat", left: 2 });
    // Forgotten again: still two left, never more.
    s = record(s, result("again", 60), 1, now);
    expect(counter(s)).toEqual({ phase: "repeat", left: 2 });
    s = next(record(next(s), result("good", 86_400), 1, now));
    expect(counter(s)).toEqual({ phase: "repeat", left: 1 });
  });

  it("takes answers back, with the repeat they queued", () => {
    const fresh = start([card(1), card(2)]);
    expect(undo(fresh)).toBe(fresh);
    const first = next(record(fresh, result("again", 60), 1, now));
    const second = next(record(first, result("good", 86_400), 1, now));
    expect(current(second)?.exercise.id).toBe(1);
    const back = undo(second);
    expect(current(back)?.exercise.id).toBe(2);
    expect(back.cards).toHaveLength(3);
    const start2 = undo(back);
    expect(start2).toEqual({ ...fresh, undone: 2 });
    // Before moving on, the checked card itself is asked again.
    expect(undo(record(fresh, result("again", 60), 1, now))).toEqual({ ...fresh, undone: 1 });
  });

  it("sums up the session", () => {
    let s = start([card(1), card(2), card(3)]);
    for (const [rating, secs, ms] of [
      ["again", 60, 30_000],
      ["good", 86_400, 40_000],
      ["hard", 86_400, 20_000],
      ["good", 600, 10_000],
    ] as const) {
      s = next(record(s, result(rating, secs), ms, now));
    }
    expect(summarize(s.answered)).toEqual({
      exercises: 3,
      firstTry: 2,
      minutes: 2,
      forgotten: [1],
    });
    expect(summarize([])).toEqual({ exercises: 0, firstTry: 0, minutes: 0, forgotten: [] });
  });

  it("shuffles the same way for the same seed, keeping every item", () => {
    const a = shuffled(["a", "b", "c", "d", "e"], 7);
    expect(shuffled(["a", "b", "c", "d", "e"], 7)).toEqual(a);
    expect(a.map((x) => x.item).sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect(a.every(({ item, index }) => ["a", "b", "c", "d", "e"][index] === item)).toBe(true);
    expect(shuffled([], 0)).toEqual([]);
  });
});

describe("pieces of structured exercises", () => {
  it("mixes an order that is never already right", () => {
    for (let seed = 0; seed < 50; seed++) {
      const order = mixedOrder(3, seed);
      expect([...order].sort()).toEqual([0, 1, 2]);
      expect(order).not.toEqual([0, 1, 2]);
    }
    expect(mixedOrder(1, 5)).toEqual([0]);
    expect(mixedOrder(0, 5)).toEqual([]);
  });

  it("moves an entry and flattens groups in grading order", () => {
    expect(moved(["a", "b", "c", "d"], 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(
      itemsOf([
        { name: "A", items: ["x", "y"] },
        { name: "B", items: ["z"] },
      ]),
    ).toEqual([
      { text: "x", category: 0 },
      { text: "y", category: 0 },
      { text: "z", category: 1 },
    ]);
  });
});
