import { describe, expect, it } from "vitest";
import { sampleLibrary } from "../../fixtures/library";
import type { SpaceSummary } from "../../lib/bindings";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { childrenOf, deletionImpact, findDeck, moveTargets, pathOf, subtree } from "./tree";

describe("tree", async () => {
  const summary = await createMemoryBackend(sampleLibrary).todaySummary();
  const med = summary.spaces.at(1) as SpaceSummary;

  it("finds decks and their paths", () => {
    expect(findDeck(summary, 21)?.space.name).toBe("Медуниверситет, 2 курс");
    expect(findDeck(summary, 999)).toBeNull();
    expect(pathOf(med, 21).map((d) => d.name)).toEqual(["Биохимия", "Цикл Кребса"]);
    expect(childrenOf(med, null).map((d) => d.name)).toEqual(["Анатомия", "Биохимия"]);
  });

  it("knows what a deletion takes and where a deck may go", () => {
    expect(subtree(med, 10).map((d) => d.id)).toEqual([10, 11, 12]);
    expect(subtree(med, 999)).toEqual([]);
    expect(deletionImpact(med, 20)).toEqual({ subdecks: 1, exercises: 4 });
    expect(moveTargets(med, 10).map((d) => d.id)).toEqual([20, 21]);
  });
});
