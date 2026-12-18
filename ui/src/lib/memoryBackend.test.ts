import { describe, expect, it } from "vitest";
import { sampleLibrary } from "../fixtures/library";
import { ApiError } from "./api";
import type { SpaceSummary } from "./bindings";
import { GIF, PNG } from "../test/pictures";
import { createMemoryBackend } from "./memoryBackend";

const kind = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e instanceof ApiError ? e.kind : "other"),
  );

describe("memory backend", () => {
  it("summarizes spaces in order with decks as a tree", async () => {
    const b = createMemoryBackend(sampleLibrary);
    const s = await b.todaySummary();
    expect(s.spaces.map((x) => x.name)).toEqual(["Английский B2", "Медуниверситет, 2 курс"]);
    const med = s.spaces.at(1) as SpaceSummary;
    expect(med.decks.map((d) => [d.name, d.depth])).toEqual([
      ["Анатомия", 0],
      ["Кости черепа", 1],
      ["Мышцы шеи", 1],
      ["Биохимия", 0],
      ["Цикл Кребса", 1],
    ]);
    expect(s.dueCount).toBe(7);
    expect(s.minutes).toBe(3);
    expect(med.decks.find((d) => d.name === "Цикл Кребса")?.exercises).toBe(4);
  });

  it("keeps names unique ignoring case, per level", async () => {
    const b = createMemoryBackend(sampleLibrary);
    expect(await kind(b.createSpace("английский b2"))).toBe("duplicate");
    expect(await kind(b.createSpace("  "))).toBe("invalid");
    expect(await kind(b.renameSpace(1, "Английский B2"))).toBe("duplicate");
    expect(await kind(b.createDeck(1, null, "анатомия"))).toBe("duplicate");
    expect(await kind(b.createDeck(1, 20, "Анатомия"))).toBe("ok");
    expect(await kind(b.renameDeck(11, "Мышцы шеи"))).toBe("duplicate");
    expect(await kind(b.createDeck(2, 10, "X"))).toBe("invalid");
    expect(await kind(b.createDeck(99, null, "X"))).toBe("not_found");
  });

  it("refuses to move a deck inside itself or to another space", async () => {
    const b = createMemoryBackend(sampleLibrary);
    expect(await kind(b.moveDeck(10, 11))).toBe("invalid");
    expect(await kind(b.moveDeck(10, 40))).toBe("invalid");
    expect(await kind(b.moveDeck(21, 10))).toBe("ok");
    const med = (await b.todaySummary()).spaces.at(1) as SpaceSummary;
    expect(med.decks.find((d) => d.id === 21)?.parentId).toBe(10);
  });

  it("deletes subtrees with their exercises", async () => {
    const b = createMemoryBackend(sampleLibrary);
    await b.deleteDeck(20);
    expect(await kind(b.getExercise(100))).toBe("not_found");
    await b.deleteSpace(2);
    const s = await b.todaySummary();
    expect(s.spaces).toHaveLength(1);
    expect(s.dueCount).toBe(2);
    expect(await kind(b.deleteSpace(2))).toBe("not_found");
  });

  it("stores exercises with clean tags and validates them", async () => {
    const b = createMemoryBackend();
    const space = await b.createSpace("S");
    const deck = await b.createDeck(space, null, "D");
    const id = await b.addExercise(deck, { kind: "true_false", statement: "Да", answer: true }, [
      " #a ",
      "A",
      "b",
    ]);
    expect((await b.getExercise(id)).tags).toEqual(["a", "b"]);
    const err = await b
      .addExercise(deck, { kind: "flashcard", front: " ", back: "x", reversible: false })
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ kind: "invalid_exercise", issues: [{ path: "front" }] });
    await b.updateExercise(id, { kind: "true_false", statement: "Нет", answer: false });
    await b.setTags(id, ["z"]);
    expect(await b.listTags()).toEqual(["z"]);
    const other = await b.createDeck(space, null, "E");
    await b.moveExercise(id, other);
    expect(await b.listExercises(deck)).toEqual([]);
    expect((await b.listExercises(other))[0]?.exercise).toMatchObject({ statement: "Нет" });
    await b.deleteExercise(id);
    expect(await kind(b.deleteExercise(id))).toBe("not_found");
  });

  it("drops answered exercises from today's queue", async () => {
    const b = createMemoryBackend(sampleLibrary);
    const [first] = await b.todayQueue();
    await b.answer(first?.exercise.id ?? 0, { type: "self_rated", rating: "good" }, 1000);
    expect(await b.todayQueue()).toHaveLength(6);
    expect(await b.previewIntervals(1)).toHaveLength(4);
  });

  it("limits new exercises per day", async () => {
    const b = createMemoryBackend(sampleLibrary, { newPerDay: 2 });
    expect((await b.todaySummary()).dueCount).toBe(2);
  });

  it("returns copies, so callers cannot change stored data", async () => {
    const b = createMemoryBackend(sampleLibrary);
    const e = await b.getExercise(100);
    e.tags.push("hack");
    expect((await b.getExercise(100)).tags).not.toContain("hack");
  });

  it("stores pictures once under their hash and serves them as data URLs", async () => {
    const b = createMemoryBackend();
    const png = await b.addMedia(PNG);
    expect(png).toEqual({
      name: expect.stringMatching(/^[0-9a-f]{64}\.png$/),
      type: "png",
      size: 11,
    });
    expect(await b.addMedia(PNG)).toEqual(png);
    expect(b.mediaUrl(png.name)).toMatch(/^data:image\/png;base64,/);
    expect((await b.addMedia(GIF)).name).toMatch(/\.gif$/);
    expect(b.mediaUrl("missing.png")).toBe("");
    expect(await kind(b.addMedia(new TextEncoder().encode("<svg/>")))).toBe("invalid");
    expect(await kind(b.addMedia(new Uint8Array(10 * 1024 * 1024 + 1)))).toBe("invalid");
  });

  it("serves seeded pictures", () => {
    expect(createMemoryBackend({ media: { "a.png": "/a.png" } }).mediaUrl("a.png")).toBe("/a.png");
  });
});
