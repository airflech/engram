import { describe, expect, it } from "vitest";
import { blend, contrast, parseHex, toHex } from "./color";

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

describe("blend", () => {
  it("paints a see-through colour over another", () => {
    expect(blend("#FFFFFF", "#000000", 0)).toBe("#000000");
    expect(blend("#FFFFFF", "#000000", 1)).toBe("#FFFFFF");
    expect(blend("#FFFFFF", "#000000", 0.5)).toBe("#808080");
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
