import type { DeckId, DeckSummary, SpaceSummary, TodaySummary } from "../../lib/bindings";

export interface Located {
  space: SpaceSummary;
  deck: DeckSummary;
}

export function findDeck(summary: TodaySummary, id: DeckId): Located | null {
  for (const space of summary.spaces) {
    const deck = space.decks.find((d) => d.id === id);
    if (deck) return { space, deck };
  }
  return null;
}

export const childrenOf = (space: SpaceSummary, id: DeckId | null) =>
  space.decks.filter((d) => d.parentId === id);

/** The deck and every deck below it. */
export function subtree(space: SpaceSummary, id: DeckId): DeckSummary[] {
  const self = space.decks.find((d) => d.id === id);
  if (!self) return [];
  return [self, ...childrenOf(space, id).flatMap((c) => subtree(space, c.id))];
}

/** Decks from the top down to `id`, inclusive. */
export function pathOf(space: SpaceSummary, id: DeckId): DeckSummary[] {
  const path: DeckSummary[] = [];
  let current = space.decks.find((d) => d.id === id);
  while (current) {
    path.unshift(current);
    const parentId = current.parentId;
    current = parentId === null ? undefined : space.decks.find((d) => d.id === parentId);
  }
  return path;
}

/** Where a deck may move: anywhere in its space except inside itself. */
export function moveTargets(space: SpaceSummary, id: DeckId): DeckSummary[] {
  const inside = new Set(subtree(space, id).map((d) => d.id));
  return space.decks.filter((d) => !inside.has(d.id));
}

/** Total exercises and sub-decks that go away with a deck. */
export function deletionImpact(
  space: SpaceSummary,
  id: DeckId,
): { subdecks: number; exercises: number } {
  const all = subtree(space, id);
  return {
    subdecks: Math.max(0, all.length - 1),
    exercises: all.reduce((n, d) => n + d.exercises, 0),
  };
}
