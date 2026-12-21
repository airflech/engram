import { describe, expect, it } from "vitest";
import { backlog } from "../fixtures/backlog";
import { createMemoryBackend } from "./memoryBackend";
import { choicesFor, daysToCatchUp, fits, minutesFor } from "./memoryPortion";

const now = new Date(2026, 11, 18, 9);

describe("portion", () => {
  it("turns minutes into exercises and back", () => {
    expect([fits(10), fits(20), minutesFor(48), minutesFor(0)]).toEqual([24, 48, 20, 0]);
  });

  it("catches up sooner with a bigger portion, or not at all", () => {
    const held = Array.from({ length: 300 }, () => ({ at: 0, days: 5 }));
    const at = 20 * 86_400_000;
    const small = daysToCatchUp(held, 24, 0, at);
    const large = daysToCatchUp(held, 96, 0, at);
    expect(large).toBeGreaterThan(0);
    expect(small ?? Infinity).toBeGreaterThan(large ?? 0);
    expect(daysToCatchUp(held, 1, 0, at)).toBeNull();
    expect(daysToCatchUp([], 24, 0, at)).toBe(0);
    expect(choicesFor(false, held, 0, at).every((c) => c.days === null)).toBe(true);
  });

  it("gives a backlog out in portions, best remembered first", async () => {
    const b = createMemoryBackend(backlog(now), { now: () => now });
    const s = await b.todaySummary();
    expect([s.dueCount, s.minutes, s.portion.waiting, s.portion.behind]).toEqual([
      48,
      20,
      102,
      true,
    ]);
    const queue = await b.todayQueue();
    const recalls = queue.map((c) => c.retrievability ?? 0);
    expect(recalls).toEqual([...recalls].sort((x, y) => y - x));
    for (const c of queue)
      await b.answer(c.exercise.id, { type: "self_rated", rating: "good" }, 1000);
    const after = await b.todaySummary();
    expect([after.dueCount, after.portion.more, after.portion.moreMinutes]).toEqual([0, 48, 20]);
    expect(await b.todayQueue()).toEqual([]);
    expect(await b.todayQueue(now, true)).toHaveLength(48);
    await b.setPortion(0);
    expect((await b.todaySummary()).dueCount).toBe(102);
  });
});
