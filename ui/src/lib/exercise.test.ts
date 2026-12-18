import { describe, expect, it } from "vitest";
import { KINDS, kindLabel, previewText } from "./exercise";

describe("previewText", () => {
  it("names each kind without revealing answers", () => {
    expect(previewText({ kind: "flashcard", front: "Q", back: "A", reversible: false })).toBe("Q");
    expect(previewText({ kind: "cloze", text: "{{Париж}} — столица" })).toBe("____ — столица");
    expect(previewText({ kind: "true_false", statement: "S", answer: true })).toBe("S");
    expect(previewText({ kind: "image_occlusion", image: "a.png", regions: [] })).toBe(
      "Подписи на изображении",
    );
    expect(previewText({ kind: "free_recall", prompt: "P", reference: "R" })).toBe("P");
  });

  it("labels every kind in Russian", () => {
    expect(KINDS).toHaveLength(10);
    expect(kindLabel("matching")).toBe("Пары");
    expect(KINDS.filter((k) => !k.available).map((k) => k.kind)).toEqual(["image_occlusion"]);
  });
});
