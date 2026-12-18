import { describe, expect, it } from "vitest";
import type { AnswerResult, QueueCard } from "../../lib/bindings";
import { current, finished, next, record, shuffled, start, summarize } from "./session";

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
