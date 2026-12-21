import { describe, expect, it } from "vitest";
import { average, crumble, draw, gather, MAX_STROKES } from "./print";

const items = (n: number, perDeck = n) =>
  Array.from({ length: n }, (_, i) => ({
    id: i,
    deckId: Math.floor(i / perDeck),
    retention: i % 2 ? 1 : 0,
  }));

const box = (count: number) =>
  draw(count).viewBox.split(" ").map(Number) as [number, number, number, number];

describe("draw", () => {
  it("gives every exercise a line of about the same length", () => {
    const { strokes } = draw(120);
    expect(strokes).toHaveLength(120);
    for (const x of strokes) {
      expect(x.d).toMatch(/^M[-\d. L]+$/);
      expect(x.length).toBeGreaterThan(45);
      expect(x.length).toBeLessThan(66);
    }
  });

  it("grows outwards: a longer print starts with the shorter one", () => {
    const small = draw(10).strokes.map((x) => x.d);
    expect(
      draw(50)
        .strokes.slice(0, 10)
        .map((x) => x.d),
    ).toEqual(small);
  });

  it("stays upright at any size and does not blow up a tiny print", () => {
    for (const n of [40, 120, MAX_STROKES]) {
      const [x, y, w, h] = box(n);
      expect(h / w).toBeGreaterThan(1.15);
      expect(h / w).toBeLessThan(1.6);
      // The core stays near the middle.
      expect(Math.abs(x + w / 2) / w).toBeLessThan(0.06);
      expect(Math.abs(y + h / 2) / h).toBeLessThan(0.06);
    }
    expect(box(1)).toEqual([...box(1)]);
    expect(box(1)[3]).toBeGreaterThanOrEqual(190);
    expect(draw(0).strokes).toEqual([]);
  });
});

describe("crumble", () => {
  it("is whole until a review is due, then breaks into dots", () => {
    expect(crumble(1, 60)).toBeUndefined();
    expect(crumble(0.9, 60)).toBeUndefined();
    const dots = (r: number) =>
      (crumble(r, 60) ?? "").split(" ").filter((x) => x === "0.01").length;
    expect(dots(0.7)).toBeGreaterThan(0);
    expect(dots(0.2)).toBeGreaterThan(dots(0.7));
    expect(crumble(-1, 60)).toBe(crumble(0, 60));
  });
});

describe("gather", () => {
  it("draws one line per exercise while they fit", () => {
    expect(gather(items(MAX_STROKES))).toHaveLength(MAX_STROKES);
  });

  it("shares lines in a large library, never across topics", () => {
    const groups = gather(items(2500, 500));
    expect(groups.length).toBeLessThanOrEqual(MAX_STROKES);
    expect(groups.flat()).toHaveLength(2500);
    for (const g of groups) expect(new Set(g.map((x) => x.deckId)).size).toBe(1);
  });
});

describe("average", () => {
  it("counts only what was reviewed", () => {
    expect(average([{ retention: null }, { retention: 0.4 }, { retention: 0.8 }])).toBeCloseTo(0.6);
    expect(average([{ retention: null }])).toBeNull();
    expect(average([])).toBeNull();
  });
});
