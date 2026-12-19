import { describe, expect, it } from "vitest";
import { createMemoryBackend } from "../lib/memoryBackend";
import { sampleLibrary } from "./library";
import { sampleLibraryEn } from "./library.en";

describe("demo libraries", () => {
  it("has the same shape in English", () => {
    const shape = (s: typeof sampleLibrary) => ({
      decks: s.decks?.map((d) => [d.id, d.spaceId, d.parentId]),
      exercises: s.exercises?.map((e) => [e.id, e.deckId, e.exercise.kind]),
    });
    expect(shape(sampleLibraryEn)).toEqual(shape(sampleLibrary));
  });

  it("is written in English", () => {
    expect(JSON.stringify({ ...sampleLibraryEn, media: {} })).not.toMatch(/[А-Яа-яЁё]/);
  });

  it("loads into the browser backend", async () => {
    const backend = createMemoryBackend(sampleLibraryEn);
    const summary = await backend.todaySummary();
    expect(summary.spaces.map((s) => s.name)).toEqual(["Medical school, year 2", "Spanish A2"]);
  });
});
