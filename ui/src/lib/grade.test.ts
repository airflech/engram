import { describe, expect, it } from "vitest";
import type { Content } from "./bindings";
import { grade, gradeText, normalize, ratingFor } from "./grade";

describe("grade (mirror of the core)", () => {
  it("normalizes case, ё, accents and punctuation", () => {
    expect(normalize("  Ёжик,  в ТУМАНЕ! ")).toBe("ежик в тумане");
    expect(normalize("café")).toBe("cafe");
    expect(normalize("й")).toBe("й");
  });

  it("accepts typos in long words only", () => {
    expect(gradeText("Париж", ["париж"])).toBe("correct");
    expect(gradeText("пориж", ["Париж"])).toBe("almost_correct");
    expect(gradeText("кот", ["кит"])).toBe("incorrect");
    expect(gradeText("", ["кит"])).toBe("incorrect");
    expect(gradeText("x", ["", "y"])).toBe("incorrect");
  });

  it("grades every auto-checked kind", () => {
    const cloze: Content = { kind: "cloze", text: "{{c1::матрикс}} и {{c2::3}}" };
    expect(grade(cloze, { kind: "cloze", answers: ["матрикс", "2"] })).toEqual({
      verdict: "incorrect",
      correct: 1,
      total: 2,
    });
    expect(grade(cloze, { kind: "cloze", answers: ["матрекс", "3"] })?.verdict).toBe(
      "almost_correct",
    );
    const mc: Content = {
      kind: "multiple_choice",
      prompt: "",
      options: [
        { text: "a", correct: true },
        { text: "b", correct: false },
        { text: "c", correct: true },
      ],
    };
    expect(grade(mc, { kind: "multiple_choice", selected: [2, 0, 0] })?.verdict).toBe("correct");
    expect(grade(mc, { kind: "multiple_choice", selected: [0] })?.verdict).toBe("incorrect");
    const tf: Content = { kind: "true_false", statement: "", answer: false };
    expect(grade(tf, { kind: "true_false", answer: false })?.verdict).toBe("correct");
    const typeIn: Content = { kind: "type_in", prompt: "", answers: ["Париж", "Paris"] };
    expect(grade(typeIn, { kind: "type_in", answer: "paris" })?.verdict).toBe("correct");
    const order: Content = { kind: "ordering", prompt: "", items: ["a", "b"] };
    expect(grade(order, { kind: "ordering", order: [0, 1] })?.verdict).toBe("correct");
    const pairs: Content = { kind: "matching", prompt: "", pairs: [{ left: "a", right: "b" }] };
    expect(grade(pairs, { kind: "matching", chosen: [1] })?.correct).toBe(0);
    const groups: Content = {
      kind: "categorize",
      prompt: "",
      categories: [
        { name: "x", items: ["1"] },
        { name: "y", items: ["2"] },
      ],
    };
    expect(grade(groups, { kind: "categorize", placement: [0, 1] })?.verdict).toBe("correct");
    expect(grade(tf, { kind: "type_in", answer: "x" })).toBeNull();
    expect(
      grade(
        { kind: "flashcard", front: "", back: "", reversible: false },
        { kind: "true_false", answer: true },
      ),
    ).toBeNull();
  });

  it("turns a verdict and confidence into a rating", () => {
    expect(ratingFor("incorrect", "sure")).toBe("again");
    expect(ratingFor("almost_correct", "sure")).toBe("hard");
    expect(ratingFor("correct", "guess")).toBe("hard");
    expect(ratingFor("correct", null)).toBe("good");
    expect(ratingFor("correct", "likely")).toBe("good");
    expect(ratingFor("correct", "sure")).toBe("easy");
  });
});
