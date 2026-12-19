import { describe, expect, it } from "vitest";
import { FIRST_STABILITY, learn, recall, recallNow, review, strengthen } from "./trace";

describe("trace", () => {
  it("follows the FSRS curve: 90% recall at stability", () => {
    expect(recall(0, 5)).toBe(1);
    expect(recall(5, 5)).toBeCloseTo(0.9, 5);
    expect(recall(50, 5)).toBeLessThan(recall(10, 5));
  });

  it("gains more from a review when nearly forgotten", () => {
    expect(strengthen(10, 0.4)).toBeGreaterThan(strengthen(10, 0.95));
    expect(strengthen(10, 1)).toBeGreaterThan(10);
    expect(strengthen(800, 0.2)).toBe(900);
  });

  it("lasts longer with each review", () => {
    let m = learn(0);
    expect(m.history).toEqual([FIRST_STABILITY]);
    m = review(m, 4000);
    m = review(m, 20_000);
    expect(m.history).toHaveLength(3);
    expect(m.history[2]).toBeGreaterThan(m.history[1] ?? Infinity);
    expect(recallNow(m, 20_000)).toBe(1);
  });
});
