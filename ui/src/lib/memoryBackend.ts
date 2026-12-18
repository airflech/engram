import { ApiError } from "./api";
import type { Backend } from "./backend";
import { grade, ratingFor } from "./grade";
import { EXTENSION, MAX_MEDIA_BYTES, MIME, sniffMedia } from "./media";
import type {
  Content,
  DeckId,
  DeckSummary,
  Exercise,
  ExerciseId,
  ExerciseView,
  Issue,
  MediaInfo,
  QueueCard,
  Rating,
  SpaceId,
  TodaySummary,
} from "./bindings";

interface Space {
  id: SpaceId;
  name: string;
}
interface Deck {
  id: DeckId;
  spaceId: SpaceId;
  parentId: DeckId | null;
  name: string;
  position: number;
}
interface Stored {
  id: ExerciseId;
  deckId: DeckId;
  exercise: Exercise;
  tags: string[];
  createdAt: string;
  reviewed: boolean;
}

export interface MemorySeed {
  spaces?: Space[];
  decks?: Deck[];
  exercises?: Omit<Stored, "reviewed" | "createdAt">[];
  /** Pictures by name, as URLs the page can load. */
  media?: Record<string, string>;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function dataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return `data:${mime};base64,${btoa(binary)}`;
}

/** Simplified intervals: the first steps of FSRS for new material. */
const RATINGS = ["again", "hard", "good", "easy"] as const;
const SECONDS: Record<Rating, number> = { again: 60, hard: 360, good: 86_400, easy: 4 * 86_400 };

const key = (name: string) => name.trim().toLocaleLowerCase("ru");
const fail = (kind: ApiError["kind"], message: string, issues: Issue[] = []): never => {
  throw new ApiError({ kind, message, issues });
};

/** Every string field of the content that must not be blank. Mirrors the core loosely: enough for demos and tests. */
function issuesOf(content: Content): Issue[] {
  const required: Record<string, unknown> = { ...content };
  delete required.kind;
  const issues: Issue[] = [];
  for (const [path, value] of Object.entries(required)) {
    if (typeof value === "string" && value.trim() === "") {
      issues.push({ path, message: "не должно быть пустым" });
    }
  }
  return issues;
}

function cleanTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/^#+/, "").trim();
    if (tag && !out.some((t) => key(t) === key(tag))) out.push(tag);
  }
  return out.sort((a, b) => key(a).localeCompare(key(b), "ru"));
}

/**
 * A backend that keeps everything in memory. Used in the browser during UI
 * development, in Storybook and in tests. It follows the core's rules for
 * names and trees; scheduling is simplified: every unreviewed exercise is due.
 */
export interface MemoryOptions {
  newPerDay?: number;
  /** The clock answers are scheduled from; tests pin it. */
  now?: () => Date;
}

export function createMemoryBackend(
  seed: MemorySeed = {},
  { newPerDay = 20, now = () => new Date() }: MemoryOptions = {},
): Backend {
  const spaces: Space[] = structuredClone(seed.spaces ?? []);
  const decks: Deck[] = structuredClone(seed.decks ?? []);
  const exercises: Stored[] = (seed.exercises ?? []).map((e) => ({
    ...structuredClone(e),
    createdAt: new Date(2026, 11, 1).toISOString(),
    reviewed: false,
  }));
  const media = new Map(Object.entries(seed.media ?? {}));
  let nextId =
    Math.max(
      0,
      ...spaces.map((x) => x.id),
      ...decks.map((x) => x.id),
      ...exercises.map((x) => x.id),
    ) + 1;

  const resolve = <T>(value: T) => Promise.resolve(structuredClone(value));
  const run = <T>(f: () => T): Promise<T> => {
    try {
      return resolve(f());
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  };
  const space = (id: SpaceId) =>
    spaces.find((x) => x.id === id) ?? fail("not_found", "space not found");
  const deck = (id: DeckId) =>
    decks.find((x) => x.id === id) ?? fail("not_found", "deck not found");
  const stored = (id: ExerciseId) =>
    exercises.find((x) => x.id === id) ?? fail("not_found", "exercise not found");
  const name = (raw: string, what: string) =>
    raw.trim() || fail("invalid", `${what} name must not be empty`);
  const subtree = (id: DeckId): DeckId[] => [
    id,
    ...decks.filter((d) => d.parentId === id).flatMap((d) => subtree(d.id)),
  ];
  const checkSibling = (spaceId: SpaceId, parentId: DeckId | null, n: string, except?: DeckId) => {
    if (
      decks.some(
        (d) =>
          d.spaceId === spaceId &&
          d.parentId === parentId &&
          d.id !== except &&
          key(d.name) === key(n),
      )
    ) {
      fail("duplicate", `name already exists: ${n}`);
    }
  };
  const validate = (exercise: Exercise) => {
    const issues = issuesOf(exercise);
    if (issues.length) fail("invalid_exercise", "invalid exercise", issues);
  };
  const view = (e: Stored): ExerciseView => ({
    id: e.id,
    deckId: e.deckId,
    exercise: e.exercise,
    tags: e.tags,
    createdAt: e.createdAt,
  });
  const queue = (): QueueCard[] =>
    exercises
      .filter((e) => !e.reviewed)
      .slice(0, newPerDay)
      .map((e) => ({ exercise: view(e), retrievability: null }));

  /** Decks in sidebar order: parents first, siblings by position. */
  const ordered = (spaceId: SpaceId): { deck: Deck; depth: number }[] => {
    const walk = (parentId: DeckId | null, depth: number): { deck: Deck; depth: number }[] =>
      decks
        .filter((d) => d.spaceId === spaceId && d.parentId === parentId)
        .sort((a, b) => a.position - b.position)
        .flatMap((d) => [{ deck: d, depth }, ...walk(d.id, depth + 1)]);
    return walk(null, 0);
  };

  return {
    todaySummary: () =>
      run((): TodaySummary => {
        const due = queue();
        return {
          dueCount: due.length,
          newCount: due.length,
          minutes: Math.ceil((due.length * 25) / 60),
          fading: [],
          spaces: [...spaces]
            .sort((a, b) => key(a.name).localeCompare(key(b.name), "ru"))
            .map((s) => ({
              id: s.id,
              name: s.name,
              decks: ordered(s.id).map(({ deck: d, depth }): DeckSummary => ({
                id: d.id,
                parentId: d.parentId,
                name: d.name,
                depth,
                due: due.filter((c) => c.exercise.deckId === d.id).length,
                exercises: exercises.filter((e) => e.deckId === d.id).length,
                retention: null,
              })),
            })),
        };
      }),
    todayQueue: () => run(queue),
    answer: (id, answer) =>
      run(() => {
        const e = stored(id);
        const outcome = answer.type === "response" ? grade(e.exercise, answer.response) : null;
        if (answer.type === "response" && !outcome)
          fail("wrong_answer_type", "ответ не подходит к этому типу упражнения");
        const rating =
          answer.type === "response" && outcome
            ? ratingFor(outcome.verdict, answer.confidence)
            : answer.type === "self_rated"
              ? answer.rating
              : "good";
        e.reviewed = true;
        return {
          outcome,
          rating,
          nextDue: new Date(now().getTime() + SECONDS[rating] * 1000).toISOString(),
        };
      }),
    previewIntervals: () =>
      resolve(RATINGS.map((rating) => ({ rating, seconds: SECONDS[rating] }))),

    createSpace: (raw) =>
      run(() => {
        const n = name(raw, "space");
        if (spaces.some((s) => key(s.name) === key(n)))
          fail("duplicate", `name already exists: ${n}`);
        const id = nextId++;
        spaces.push({ id, name: n });
        return id;
      }),
    renameSpace: (id, raw) =>
      run(() => {
        const n = name(raw, "space");
        const s = space(id);
        if (spaces.some((x) => x.id !== id && key(x.name) === key(n)))
          fail("duplicate", `name already exists: ${n}`);
        s.name = n;
        return null;
      }),
    deleteSpace: (id) =>
      run(() => {
        space(id);
        const gone = new Set(decks.filter((d) => d.spaceId === id).map((d) => d.id));
        spaces.splice(
          spaces.findIndex((s) => s.id === id),
          1,
        );
        remove(decks, (d) => gone.has(d.id));
        remove(exercises, (e) => gone.has(e.deckId));
        return null;
      }),

    createDeck: (spaceId, parentId, raw) =>
      run(() => {
        const n = name(raw, "deck");
        space(spaceId);
        if (parentId !== null && deck(parentId).spaceId !== spaceId)
          fail("invalid", "parent deck belongs to another space");
        checkSibling(spaceId, parentId, n);
        const siblings = decks.filter((d) => d.spaceId === spaceId && d.parentId === parentId);
        const id = nextId++;
        decks.push({
          id,
          spaceId,
          parentId,
          name: n,
          position: Math.max(-1, ...siblings.map((d) => d.position)) + 1,
        });
        return id;
      }),
    renameDeck: (id, raw) =>
      run(() => {
        const n = name(raw, "deck");
        const d = deck(id);
        checkSibling(d.spaceId, d.parentId, n, id);
        d.name = n;
        return null;
      }),
    moveDeck: (id, parentId) =>
      run(() => {
        const d = deck(id);
        if (parentId !== null) {
          if (deck(parentId).spaceId !== d.spaceId)
            fail("invalid", "cannot move a deck to another space");
          if (subtree(id).includes(parentId)) fail("invalid", "cannot move a deck inside itself");
        }
        checkSibling(d.spaceId, parentId, d.name, id);
        d.parentId = parentId;
        return null;
      }),
    deleteDeck: (id) =>
      run(() => {
        deck(id);
        const gone = new Set(subtree(id));
        remove(decks, (d) => gone.has(d.id));
        remove(exercises, (e) => gone.has(e.deckId));
        return null;
      }),

    listExercises: (deckId) => run(() => exercises.filter((e) => e.deckId === deckId).map(view)),
    getExercise: (id) => run(() => view(stored(id))),
    addExercise: (deckId, exercise, tags = []) =>
      run(() => {
        deck(deckId);
        validate(exercise);
        const id = nextId++;
        exercises.push({
          id,
          deckId,
          exercise: structuredClone(exercise),
          tags: cleanTags(tags),
          createdAt: new Date().toISOString(),
          reviewed: false,
        });
        return id;
      }),
    updateExercise: (id, exercise) =>
      run(() => {
        const e = stored(id);
        validate(exercise);
        e.exercise = structuredClone(exercise);
        return null;
      }),
    moveExercise: (id, deckId) =>
      run(() => {
        deck(deckId);
        stored(id).deckId = deckId;
        return null;
      }),
    deleteExercise: (id) =>
      run(() => {
        stored(id);
        remove(exercises, (e) => e.id === id);
        return null;
      }),
    setTags: (id, tags) =>
      run(() => {
        stored(id).tags = cleanTags(tags);
        return null;
      }),
    listTags: () => run(() => cleanTags(exercises.flatMap((e) => e.tags))),

    addMedia: async (bytes): Promise<MediaInfo> => {
      if (bytes.length > MAX_MEDIA_BYTES) fail("invalid", "picture is larger than 10 MB");
      const type = sniffMedia(bytes) ?? fail("invalid", "not a PNG, JPEG, WebP or GIF picture");
      const name = `${await sha256(bytes)}.${EXTENSION[type]}`;
      if (!media.has(name)) media.set(name, dataUrl(bytes, MIME[type]));
      return { name, type, size: bytes.length };
    },
    mediaUrl: (name) => media.get(name) ?? "",
  };
}

function remove<T>(items: T[], gone: (item: T) => boolean) {
  for (let i = items.length - 1; i >= 0; i--) if (gone(items[i] as T)) items.splice(i, 1);
}
