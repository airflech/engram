import { describe, expect, it } from "vitest";
import type { ExerciseKind } from "../../lib/bindings";
import { KINDS } from "../../lib/exercise";
import {
  blankContent,
  contentOf,
  issuesByPath,
  moved,
  questionOf,
  switchKind,
  toExercise,
  withoutEmptyRows,
} from "./draft";

describe("draft", () => {
  it("has a blank of every kind", () => {
    for (const { kind } of KINDS) expect(blankContent(kind as ExerciseKind).kind).toBe(kind);
  });

  it("keeps the question when the kind changes", () => {
    const card = {
      kind: "flashcard" as const,
      front: "Столица Франции?",
      back: "Париж",
      reversible: false,
    };
    for (const kind of ["cloze", "true_false", "type_in", "matching"] as const) {
      expect(questionOf(switchKind(card, kind))).toBe("Столица Франции?");
    }
    expect(switchKind(card, "flashcard")).toBe(card);
    expect(questionOf(switchKind(card, "image_occlusion"))).toBe("");
    expect(
      questionOf(switchKind({ kind: "image_occlusion", image: "", regions: [] }, "cloze")),
    ).toBe("");
  });

  it("drops rows left completely empty", () => {
    expect(
      withoutEmptyRows({
        kind: "multiple_choice",
        prompt: "p",
        options: [
          { text: "a", correct: true },
          { text: " ", correct: false },
          { text: "", correct: true },
        ],
      }),
    ).toMatchObject({ options: [{ text: "a" }, { text: "", correct: true }] });
    expect(withoutEmptyRows({ kind: "type_in", prompt: "p", answers: ["a", ""] })).toMatchObject({
      answers: ["a"],
    });
    expect(withoutEmptyRows({ kind: "ordering", prompt: "p", items: ["", "b"] })).toMatchObject({
      items: ["b"],
    });
    expect(
      withoutEmptyRows({
        kind: "matching",
        prompt: "p",
        pairs: [
          { left: "", right: "" },
          { left: "a", right: "" },
        ],
      }),
    ).toMatchObject({
      pairs: [{ left: "a", right: "" }],
    });
    expect(
      withoutEmptyRows({
        kind: "categorize",
        prompt: "p",
        categories: [
          { name: "", items: [""] },
          { name: "A", items: ["x", ""] },
        ],
      }),
    ).toMatchObject({ categories: [{ name: "A", items: ["x"] }] });
    const card = blankContent("flashcard");
    expect(withoutEmptyRows(card)).toBe(card);
  });

  it("adds hint and explanation only when written", () => {
    const content = blankContent("cloze");
    expect(toExercise(content, " ", "")).toEqual(content);
    expect(toExercise(content, " h ", "e")).toEqual({ ...content, hint: "h", explanation: "e" });
    expect(contentOf({ ...content, hint: "h" })).toEqual(content);
  });

  it("indexes issues by path", () => {
    expect(
      issuesByPath([
        { path: "a", message: "x" },
        { path: "a", message: "y" },
        { path: "b", message: "z" },
      ]),
    ).toEqual({ a: "x; y", b: "z" });
  });

  it("moves rows within bounds", () => {
    expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moved(["a", "b"], 0, -1)).toEqual(["a", "b"]);
  });
});
