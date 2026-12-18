import { describe, expect, it } from "vitest";
import { fitRegion, nudged, spanned } from "./regions";

const r = { x: 0.1, y: 0.1, width: 0.2, height: 0.2, label: "ядро" };

describe("regions", () => {
  it("spans two corners in any order, inside the picture", () => {
    expect(spanned({ x: 0.5, y: 0.6 }, { x: 0.2, y: 0.1 }, "L")).toEqual({
      x: 0.2,
      y: 0.1,
      width: 0.3,
      height: 0.5,
      label: "L",
    });
    expect(spanned({ x: -0.2, y: 0.9 }, { x: 0.3, y: 1.4 })).toMatchObject({
      x: 0,
      y: 0.9,
      width: 0.3,
      height: 0.1,
    });
  });

  it("keeps a region on the picture and not too small", () => {
    expect(fitRegion({ ...r, x: 0.95, width: 0.2 })).toMatchObject({ x: 0.8, width: 0.2 });
    expect(fitRegion({ ...r, width: 0, height: -1 })).toMatchObject({ width: 0.02, height: 0.02 });
    expect(fitRegion({ ...r, x: -1, y: 2 })).toMatchObject({ x: 0, y: 0.8 });
  });

  it("moves with arrows and resizes with Shift", () => {
    expect(nudged(r, "ArrowRight", false, false)).toMatchObject({ x: 0.11, y: 0.1 });
    expect(nudged(r, "ArrowUp", false, true)).toMatchObject({ y: 0.05 });
    expect(nudged(r, "ArrowLeft", true, false)).toMatchObject({ x: 0.1, width: 0.19 });
    expect(nudged(r, "ArrowDown", true, true)).toMatchObject({ height: 0.25 });
    expect(nudged(r, "Enter", false, false)).toBeNull();
  });
});
