import { describe, expect, it } from "vitest";
import { blanked, nextGroup, parseCloze } from "./cloze";

describe("cloze", () => {
  it("parses numbered and plain gaps with hints", () => {
    expect(parseCloze("{{c2::Париж::город}} — столица {{Франции}}.")).toEqual([
      { type: "gap", answer: "Париж", hint: "город", group: 2 },
      { type: "text", text: " — столица " },
      { type: "gap", answer: "Франции", hint: null, group: 3 },
      { type: "text", text: "." },
    ]);
  });

  it("blanks gaps and shows hints", () => {
    expect(blanked("If I {{had known::know}} it")).toBe("If I ____ (know) it");
    expect(blanked("без пропусков")).toBe("без пропусков");
  });

  it("finds the next free group", () => {
    expect(nextGroup("")).toBe(1);
    expect(nextGroup("{{c1::a}} {{c4::b}}")).toBe(5);
  });
});
