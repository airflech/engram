import type { Exercise } from "../lib/bindings";
import type { MemorySeed } from "../lib/memoryBackend";

/** A library left alone for `days` days, with `size` exercises gone overdue. */
export const backlog = (now: Date, size = 150, days = 14): MemorySeed => {
  const topics = ["Анатомия", "Биохимия", "Гистология"];
  const at = new Date(now.getTime() - days * 86_400_000).toISOString();
  const exercises = Array.from({ length: size }, (_, i) => ({
    id: 100 + i,
    deckId: 10 + (i % topics.length),
    exercise: {
      kind: "flashcard",
      front: `Вопрос ${i + 1}`,
      back: "Ответ",
      reversible: false,
    } satisfies Exercise as Exercise,
    tags: [],
    stability: 2 + (i % 9),
  }));
  return {
    spaces: [{ id: 1, name: "Медуниверситет" }],
    decks: topics.map((name, i) => ({ id: 10 + i, spaceId: 1, parentId: null, name, position: i })),
    exercises,
    log: exercises.map((e) => ({ exerciseId: e.id, at, rating: "good" as const })),
  };
};
