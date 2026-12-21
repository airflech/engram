import { describe, expect, it } from "vitest";
import { createMemoryBackend } from "./memoryBackend";
import { mistakes, statsOf, streaks, type LogEntry } from "./memoryStats";

const dayStart = new Date(2026, 11, 18);
const at = (days: number, hours = 10) =>
  new Date(dayStart.getTime() + days * 86_400_000 + hours * 3_600_000);
const entry = (exerciseId: number, day: number, rating: LogEntry["rating"]): LogEntry => ({
  exerciseId,
  at: at(day),
  rating,
  durationMs: 30_000,
});

describe("memory statistics", () => {
  it("counts streaks up to today or yesterday", () => {
    expect(streaks([])).toEqual({ current: 0, longest: 0 });
    expect(streaks([0, -1, -2, -5])).toEqual({ current: 3, longest: 3 });
    expect(streaks([-1, -4, -5, -6])).toEqual({ current: 1, longest: 3 });
    expect(streaks([-3])).toEqual({ current: 0, longest: 1 });
  });

  it("forgives one missed day a week", () => {
    expect(streaks([0, -2, -3])).toEqual({ current: 3, longest: 3 });
    expect(streaks([-2, -3])).toEqual({ current: 2, longest: 2 });
    expect(streaks([0, -2, -4, -6])).toEqual({ current: 2, longest: 2 });
    expect(streaks([0, -2, -3, -4, -5, -6, -7, -9]).current).toBe(8);
  });

  it("keeps mistakes until recalled on a later day", () => {
    const log = [
      entry(1, -8, "again"),
      entry(2, -2, "again"),
      entry(2, -1, "good"),
      entry(3, 0, "again"),
      entry(3, 0, "good"),
    ];
    expect(mistakes(log, dayStart)).toEqual([3]);
  });

  it("sums activity, recall and the forecast", () => {
    const st = statsOf({
      log: [entry(1, -1, "good"), entry(1, 0, "again"), entry(2, 0, "good")],
      dayStart,
      daily: 10,
      newCount: 4,
      dueAt: [at(0), at(3), at(40)],
    });
    expect(st.activity.slice(-2)).toEqual([1, 2]);
    expect(st.minutes).toBe(2);
    expect(st.recall).toBe(0);
    expect(st.forecast[0]).toBe(1);
    expect(st.forecast[3]).toBe(1);
    expect(st.goal).toEqual({ daily: 10, done: 2, streak: 2 });
    expect(st.maturity.new).toBe(4);
    expect(st.mistakes).toBe(1);
  });
});

describe("memory backend queues", () => {
  const seed = {
    spaces: [{ id: 1, name: "Школа" }],
    decks: [
      { id: 10, spaceId: 1, parentId: null, name: "Химия", position: 0 },
      { id: 11, spaceId: 1, parentId: 10, name: "Металлы", position: 0 },
      { id: 12, spaceId: 1, parentId: null, name: "Физика", position: 1 },
    ],
    exercises: [100, 101, 102].map((id, i) => ({
      id,
      deckId: [10, 11, 12][i] ?? 10,
      exercise: { kind: "true_false" as const, statement: `s${id}`, answer: true },
      tags: [],
    })),
    log: [{ exerciseId: 101, at: at(-1).toISOString(), rating: "again" as const }],
  };

  it("reviews a topic with its subtopics, and the week's mistakes", async () => {
    const b = createMemoryBackend(seed, { now: () => at(0) });
    expect((await b.deckQueue(10)).map((c) => c.exercise.id)).toEqual([101, 100]);
    expect((await b.mistakesQueue()).map((c) => c.exercise.id)).toEqual([101]);
    await expect(b.deckQueue(99)).rejects.toMatchObject({ kind: "not_found" });
  });

  it("stores the goal and counts today's answers", async () => {
    const b = createMemoryBackend(seed, { now: () => at(0) });
    await b.setDailyGoal(5);
    await b.answer(100, { type: "self_rated", rating: "good" }, 1000);
    expect((await b.stats()).goal).toEqual({ daily: 5, done: 1, streak: 2 });
    expect((await b.todaySummary()).goal.done).toBe(1);
  });
});
