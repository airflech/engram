import type { DeckId, Ink, Mark, TodaySummary } from "../../lib/bindings";
import type { PrintStroke } from "../../design-system/components";
import { average, gather, MAX_STROKES } from "../../design-system/print";

/** A stroke of the library's print: one exercise, or a few of one topic in a large library. */
export interface LibraryStroke extends PrintStroke {
  ids: number[];
  deckId: DeckId;
  topic: string;
}

interface Options {
  /** Only these topics. */
  decks?: ReadonlySet<DeckId>;
  /** Only exercises that pass. */
  where?: (mark: Mark) => boolean;
  /** Recall known better than the summary, e.g. from answers just given. */
  recalled?: ReadonlyMap<number, number>;
  max?: number;
}

/** The library as strokes, topic by topic. */
export function strokesOf(
  summary: TodaySummary,
  { decks, where, recalled, max = MAX_STROKES }: Options = {},
): LibraryStroke[] {
  const about = new Map<DeckId, { name: string; ink: Ink }>();
  for (const space of summary.spaces) for (const d of space.decks) about.set(d.id, d);
  const marks = summary.print
    .filter((m) => (!decks || decks.has(m.deckId)) && (!where || where(m)))
    .map((m) => ({
      id: m.exerciseId,
      deckId: m.deckId,
      retention: recalled?.get(m.exerciseId) ?? m.retention,
    }));
  return gather(marks, max).flatMap((group) => {
    const deckId = group[0]?.deckId;
    const deck = deckId === undefined ? undefined : about.get(deckId);
    if (deckId === undefined || !deck) return [];
    return {
      ids: group.map((m) => m.id),
      deckId,
      topic: deck.name,
      ink: deck.ink,
      retention: average(group),
    };
  });
}
