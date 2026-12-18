import { describe, expect, it } from "vitest";
import { contrast, luminance, mix, parseHex, toHex } from "./color";

describe("parseHex / toHex", () => {
  it("round-trips colors", () => {
    expect(toHex(parseHex("#2b45d4"))).toBe("#2B45D4");
    expect(parseHex("FFFFFF")).toEqual([255, 255, 255]);
  });

  it("rejects malformed input", () => {
    expect(() => parseHex("#fff")).toThrow(/#rrggbb/);
    expect(() => parseHex("blue")).toThrow();
  });

  it("clamps out-of-gamut channels", () => {
    expect(toHex([300, -5, 127.6])).toBe("#FF0080");
  });
});

describe("mix", () => {
  it("returns the endpoints at 0 and 1", () => {
    expect(mix("#2B45D4", "#5E6680", 0)).toBe("#2B45D4");
    expect(mix("#2B45D4", "#5E6680", 1)).toBe("#5E6680");
  });

  it("clamps t outside 0..1", () => {
    expect(mix("#000000", "#FFFFFF", -1)).toBe("#000000");
    expect(mix("#000000", "#FFFFFF", 2)).toBe("#FFFFFF");
  });

  it("moves lightness monotonically from black to white", () => {
    const steps = [0, 0.25, 0.5, 0.75, 1].map((t) => luminance(mix("#000000", "#FFFFFF", t)));
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1] as number);
  });
});

describe("contrast", () => {
  it("matches WCAG reference values", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });

  it("is symmetric", () => {
    expect(contrast("#2B45D4", "#F3F5F4")).toBeCloseTo(contrast("#F3F5F4", "#2B45D4"), 10);
  });
});
