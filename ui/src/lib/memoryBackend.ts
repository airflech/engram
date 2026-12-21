import { ApiError } from "./api";
import type { Backend } from "./backend";
import { INKS } from "../design-system/ink";
import { average, WHOLE } from "../design-system/print";
import { previewText } from "./exercise";
import { grade, ratingFor } from "./grade";
import { goalOf, mistakes, statsOf, type LogEntry } from "./memoryStats";
import { choicesFor, fits, minutesFor } from "./memoryPortion";
import { previewOf, readCsvText, readPackText, type ReadDeck, type ReadPack } from "./memoryPacks";
import { createMemoryMcp, type SeedBatch, type SeedWaiting } from "./memoryMcp";
import { EXTENSION, MAX_MEDIA_BYTES, MIME, sniffMedia } from "./media";
import type {
  AiSetup,
  Backup,
  BatchId,
  Connection,
  Content,
  DeckId,
  DeckSummary,
  Exercise,
  ExerciseId,
  ExerciseView,
  Ink,
  Issue,
  MediaInfo,
  QueueCard,
  Rating,
  SpaceId,
  TodaySummary,
} from "./bindings";

/** What the demo's "model" writes, whatever it is asked. */
const demoAnswer = () =>
  JSON.stringify({
    format: "engram-pack",
    version: 1,
    title: "Память",
    decks: [
      {
        name: "Как устроена память",
        exercises: [
          { kind: "flashcard", front: "Энграмма", back: "След, который память оставляет в мозге" },
          {
            kind: "true_false",
            statement: "Повторение перед сном мешает запомнить",
            answer: false,
          },
          { kind: "type_in", prompt: "Кто описал кривую забывания?", answers: ["Эббингауз"] },
        ],
      },
    ],
  });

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
  /** Chosen colour; otherwise it follows from the id, as in the core. */
  ink?: Ink;
  /** The addition of an AI program it came with. */
  batch?: BatchId;
  /** The learner changed it since. */
  changed?: boolean;
}
interface Stored {
  id: ExerciseId;
  deckId: DeckId;
  exercise: Exercise;
  tags: string[];
  createdAt: string;
  reviewed: boolean;
  /** Days the memory holds after the last answer; by default the interval of its rating. */
  stability?: number;
  /** The addition of an AI program it came with. */
  batch?: BatchId;
  /** The learner changed it since. */
  changed?: boolean;
}

export interface MemorySeed {
  spaces?: Space[];
  decks?: Deck[];
  exercises?: (Omit<Stored, "reviewed" | "createdAt"> & { createdAt?: string })[];
  /** Pictures by name, as URLs the page can load. */
  media?: Record<string, string>;
  /** Answers given before, oldest first. */
  log?: { exerciseId: ExerciseId; at: string; rating: Rating; durationMs?: number }[];
  /** Additions of AI programs; topics and exercises name theirs in `batch`. */
  batches?: SeedBatch[];
  /** Additions the learner has not let in yet. */
  waiting?: SeedWaiting[];
  connection?: Partial<Connection>;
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
 * names and trees; scheduling is simplified: every unreviewed exercise is due,
 * and so is one with a stability of its own once it slips below 90%.
 */
export interface MemoryOptions {
  newPerDay?: number;
  /** The clock answers are scheduled from; tests pin it. */
  now?: () => Date;
}

export function createMemoryBackend(
  seed: MemorySeed = {},
  { newPerDay: initialNew = 20, now = () => new Date() }: MemoryOptions = {},
): Backend {
  const spaces: Space[] = structuredClone(seed.spaces ?? []);
  const decks: Deck[] = structuredClone(seed.decks ?? []);
  const exercises: Stored[] = (seed.exercises ?? []).map((e) => ({
    createdAt: new Date(2026, 11, 1).toISOString(),
    ...structuredClone(e),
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

  let pending: ReadPack | null = null;
  let ai: AiSetup | null = null;
  let daily = 20;
  let newPerDay = initialNew;
  let portion = 20;
  const undoable: { id: ExerciseId; stability: number | undefined }[] = [];
  const log: LogEntry[] = (seed.log ?? []).map((l) => ({
    exerciseId: l.exerciseId,
    at: new Date(l.at),
    rating: l.rating,
    durationMs: l.durationMs ?? 20_000,
  }));
  for (const l of log) {
    const e = exercises.find((x) => x.id === l.exerciseId);
    if (e) e.reviewed = true;
  }
  const dayStart = () => {
    const d = new Date(now());
    d.setHours(0, 0, 0, 0);
    return d;
  };
  const lastAnswer = (id: ExerciseId) => log.findLast((l) => l.exerciseId === id);
  const dueAt = (id: ExerciseId) => {
    const l = lastAnswer(id);
    if (!l) return null;
    const own = exercises.find((e) => e.id === id)?.stability;
    return new Date(l.at.getTime() + (own ? own * 86_400 : SECONDS[l.rating]) * 1000);
  };
  /** The forgetting curve of FSRS: 90% when as much time has passed as the memory holds. */
  const recallOf = (e: Stored): number | null => {
    const last = e.reviewed ? lastAnswer(e.id) : undefined;
    const due = dueAt(e.id);
    if (!last || !due) return null;
    const held = Math.max(1, due.getTime() - last.at.getTime());
    const passed = Math.max(0, now().getTime() - last.at.getTime());
    return (1 + ((19 / 81) * passed) / held) ** -0.5;
  };
  const card = (e: Stored): QueueCard => ({
    exercise: view(e),
    retrievability: e.reviewed ? 0.8 : null,
  });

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
  /** Everything there is to do today, before it is portioned out. */
  const load = () => {
    const due = exercises
      .filter((e) => e.stability !== undefined && (recallOf(e) ?? 1) < WHOLE)
      .sort((a, b) => (recallOf(a) ?? 1) - (recallOf(b) ?? 1));
    const full = portion ? fits(portion) : 500;
    const done = new Set(log.filter((l) => l.at >= dayStart()).map((l) => l.exerciseId)).size;
    const behind = due.length > full;
    const fresh = behind ? [] : exercises.filter((e) => !e.reviewed).slice(0, newPerDay);
    const take = (room: number): Stored[] =>
      due.length > room
        ? due.slice(due.length - room).reverse()
        : [...due, ...fresh.slice(0, portion ? room - due.length : fresh.length)];
    const left = portion ? Math.max(0, full - done) : full;
    return { due, fresh, full, done, behind, left, take };
  };
  const cards = (items: Stored[]): QueueCard[] =>
    items.map((e) => ({ exercise: view(e), retrievability: recallOf(e) }));

  /** Decks in sidebar order: parents first, siblings by position. */
  const ordered = (spaceId: SpaceId): { deck: Deck; depth: number }[] => {
    const walk = (parentId: DeckId | null, depth: number): { deck: Deck; depth: number }[] =>
      decks
        .filter((d) => d.spaceId === spaceId && d.parentId === parentId)
        .sort((a, b) => a.position - b.position)
        .flatMap((d) => [{ deck: d, depth }, ...walk(d.id, depth + 1)]);
    return walk(null, 0);
  };

  const spacesInOrder = () =>
    [...spaces].sort((a, b) => key(a.name).localeCompare(key(b.name), "ru"));
  const inkOf = (d: Deck): Ink => d.ink ?? (INKS[(d.id - 1) % INKS.length] as Ink);
  const pathTo = (id: DeckId): string[] => {
    const d = deck(id);
    return [...(d.parentId === null ? [] : pathTo(d.parentId)), d.name];
  };

  const mcp = createMemoryMcp(
    { spaces, decks, exercises, newId: () => nextId++, pathTo, now, run },
    seed,
  );

  type Snapshot = {
    spaces: Space[];
    decks: Deck[];
    exercises: Stored[];
    log: LogEntry[];
    media: [string, string][];
    daily: number;
    newPerDay: number;
    portion: number;
  };
  const backups: { backup: Backup; snapshot: Snapshot }[] = [];
  const takeBackup = (): Backup => {
    const at = now();
    const stamp = at.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    let name = `engram-${stamp}.db`;
    for (let n = 2; backups.some((b) => b.backup.name === name); n++)
      name = `engram-${stamp}-${n}.db`;
    const snapshot: Snapshot = structuredClone({
      spaces,
      decks,
      exercises,
      log,
      media: [...media],
      daily,
      newPerDay,
      portion,
    });
    const backup = {
      name,
      createdAt: at.toISOString(),
      bytes: JSON.stringify(snapshot).length,
    };
    backups.unshift({ backup, snapshot });
    backups.splice(14);
    return backup;
  };

  return {
    ...mcp.api,
    listBackups: () => resolve(backups.map((b) => b.backup)),
    createBackup: () => run(takeBackup),
    restoreBackup: (backupName) =>
      run(() => {
        const found =
          backups.find((b) => b.backup.name === backupName) ?? fail("not_found", "нет такой копии");
        const snap = structuredClone(found.snapshot);
        takeBackup();
        spaces.splice(0, spaces.length, ...snap.spaces);
        decks.splice(0, decks.length, ...snap.decks);
        exercises.splice(0, exercises.length, ...snap.exercises);
        log.splice(0, log.length, ...snap.log);
        media.clear();
        for (const [k, v] of snap.media) media.set(k, v);
        daily = snap.daily;
        newPerDay = snap.newPerDay;
        portion = snap.portion;
        undoable.length = 0;
        return null;
      }),
    todaySummary: () =>
      run((): TodaySummary => {
        const work = load();
        const today = work.take(work.left);
        const reviews = today.filter((e) => e.reviewed).length;
        const more = !today.length && work.left === 0 ? work.take(work.full).length : 0;
        const recalls = work.due.map((e) => recallOf(e) ?? 1);
        const held = exercises.flatMap((e) => {
          const last = e.reviewed ? lastAnswer(e.id) : undefined;
          return last && e.stability !== undefined
            ? [{ at: last.at.getTime(), days: e.stability }]
            : [];
        });
        const waiting = [...work.due, ...work.fresh];
        return {
          dueCount: today.length,
          newCount: today.length - reviews,
          minutes: minutesFor(today.length),
          portion: {
            minutes: portion,
            choosable: work.done + waiting.length > fits(10),
            waiting: work.due.length - reviews,
            more,
            moreMinutes: minutesFor(more),
            behind: work.behind,
            recall: recalls.length ? recalls.reduce((a, b) => a + b, 0) / recalls.length : null,
            choices: choicesFor(work.behind, held, work.done, now().getTime()),
          },
          fading: cards(work.due)
            .flatMap(({ exercise: e, retrievability: r }) =>
              r !== null && r < 0.7
                ? [
                    {
                      exerciseId: e.id,
                      deckId: e.deckId,
                      prompt: previewText(e.exercise),
                      path: pathTo(e.deckId),
                      retention: r,
                      overdueDays: Math.max(
                        0,
                        Math.floor((now().getTime() - (dueAt(e.id)?.getTime() ?? 0)) / 86_400_000),
                      ),
                    },
                  ]
                : [],
            )
            .slice(0, 5),
          print: spacesInOrder().flatMap((s) =>
            ordered(s.id).flatMap(({ deck: d }) =>
              exercises
                .filter((e) => e.deckId === d.id)
                .map((e) => ({
                  exerciseId: e.id,
                  deckId: d.id,
                  retention: recallOf(e),
                  createdAt: e.createdAt,
                })),
            ),
          ),
          goal: goalOf(log, dayStart(), daily),
          mistakes: mistakes(log, dayStart()).length,
          waiting: mcp.summary(),
          spaces: spacesInOrder().map((s) => ({
            id: s.id,
            name: s.name,
            decks: ordered(s.id).map(({ deck: d, depth }): DeckSummary => ({
              id: d.id,
              parentId: d.parentId,
              name: d.name,
              depth,
              due: waiting.filter((e) => e.deckId === d.id).length,
              exercises: exercises.filter((e) => e.deckId === d.id).length,
              retention: average(
                exercises
                  .filter((e) => subtree(d.id).includes(e.deckId))
                  .map((e) => ({ retention: recallOf(e) })),
              ),
              ink: inkOf(d),
            })),
          })),
        };
      }),
    todayQueue: (_now, more) =>
      run(() => {
        const work = load();
        return cards(work.take(more ? work.full : work.left));
      }),
    setPortion: (minutes) =>
      run(() => {
        portion = minutes;
        return null;
      }),
    deckQueue: (deckId) =>
      run(() => {
        deck(deckId);
        const inside = new Set(subtree(deckId));
        const all = exercises.filter((e) => inside.has(e.deckId));
        return [...all.filter((e) => e.reviewed), ...all.filter((e) => !e.reviewed)].map(card);
      }),
    mistakesQueue: () =>
      run(() =>
        mistakes(log, dayStart()).flatMap((id) => {
          const e = exercises.find((x) => x.id === id);
          return e ? [card(e)] : [];
        }),
      ),
    stats: () =>
      run(() =>
        statsOf({
          log,
          dayStart: dayStart(),
          daily,
          newCount: exercises.filter((e) => !e.reviewed).length,
          dueAt: exercises.flatMap((e) => {
            const d = e.reviewed ? dueAt(e.id) : null;
            return d ? [d] : [];
          }),
        }),
      ),
    setDailyGoal: (goal) =>
      run(() => {
        daily = Math.min(1000, Math.max(0, Math.round(goal)));
        return null;
      }),
    newPerDay: () => run(() => newPerDay),
    setNewPerDay: (count) =>
      run(() => {
        newPerDay = Math.min(1000, Math.max(0, Math.round(count)));
        return null;
      }),
    undoAnswer: (id) =>
      run(() => {
        const at = log.findLastIndex((l) => l.exerciseId === id);
        if (undoable.at(-1)?.id !== id || at < 0) fail("not_found", "answer not found");
        const before = undoable.pop()?.stability;
        log.splice(at, 1);
        const e = stored(id);
        e.reviewed = log.some((l) => l.exerciseId === id);
        if (before === undefined) delete e.stability;
        else e.stability = before;
        return null;
      }),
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
        undoable.push({ id, stability: e.stability });
        if (e.stability !== undefined)
          e.stability = rating === "again" ? SECONDS.again / 86_400 : e.stability * 2.5;
        log.push({ exerciseId: id, at: now(), rating, durationMs: 20_000 });
        return {
          outcome,
          rating,
          nextDue: (dueAt(id) ?? now()).toISOString(),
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
    setDeckInk: (id, ink) =>
      run(() => {
        Object.assign(deck(id), { ink, changed: true });
        return null;
      }),
    renameDeck: (id, raw) =>
      run(() => {
        const n = name(raw, "deck");
        const d = deck(id);
        checkSibling(d.spaceId, d.parentId, n, id);
        d.name = n;
        d.changed = true;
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
        d.changed = true;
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
        e.changed = true;
        return null;
      }),
    moveExercise: (id, deckId) =>
      run(() => {
        deck(deckId);
        Object.assign(stored(id), { deckId, changed: true });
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
        Object.assign(stored(id), { tags: cleanTags(tags), changed: true });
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
    readImport: async (file) => {
      const text = await file.text();
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      const title = file.name.replace(/\.[^.]*$/, "").trim() || "Импорт";
      return run(() => {
        if (["engram", "apkg", "colpkg"].includes(ext) || text.startsWith("PK")) {
          fail(
            "bad_pack",
            "в браузере читаются только JSON и CSV; архивы открываются в приложении",
          );
        }
        pending = ["csv", "tsv", "txt"].includes(ext)
          ? readCsvText(text, title)
          : readPackText(text);
        return previewOf(pending);
      });
    },
    readImportText: (text) =>
      run(() => {
        pending = readPackText(text);
        return previewOf(pending);
      }),
    aiSetup: () => run(() => ai),
    aiModels: () => run(() => ["demo-large", "demo-small"]),
    saveAi: (service, model, key) =>
      run(() => {
        ai = { service, model, hasKey: !!key || !!ai?.hasKey };
        return true;
      }),
    forgetAi: () =>
      run(() => {
        ai = null;
        return null;
      }),
    aiGenerate: (_prompt, onProgress) =>
      run(() => {
        pending = readPackText(demoAnswer());
        const preview = previewOf(pending);
        onProgress(preview.exercises);
        return preview;
      }),
    aiStop: () => run(() => null),
    importPending: (target) =>
      run(() => {
        const pack = pending ?? fail("not_found", "nothing read to import");
        let spaceId: SpaceId;
        if (target.type === "space") spaceId = space(target.id).id;
        else {
          const n = name(target.name, "space");
          if (spaces.some((x) => key(x.name) === key(n)))
            fail("duplicate", `name already exists: ${n}`);
          spaceId = nextId++;
          spaces.push({ id: spaceId, name: n });
        }
        const report = {
          spaceId,
          decksCreated: 0,
          exercisesAdded: 0,
          duplicates: 0,
          rejected: 0,
          pictures: 0,
        };
        const place = (d: ReadDeck, parentId: DeckId | null) => {
          let target = decks.find(
            (x) => x.spaceId === spaceId && x.parentId === parentId && key(x.name) === key(d.name),
          );
          if (!target) {
            const siblings = decks.filter((x) => x.spaceId === spaceId && x.parentId === parentId);
            target = {
              id: nextId++,
              spaceId,
              parentId,
              name: d.name,
              position: Math.max(-1, ...siblings.map((x) => x.position)) + 1,
            };
            decks.push(target);
            report.decksCreated += 1;
          }
          const id = target.id;
          const have = new Set(
            exercises.filter((e) => e.deckId === id).map((e) => JSON.stringify(e.exercise)),
          );
          for (const { exercise, tags } of d.exercises) {
            const k = JSON.stringify(exercise);
            if (have.has(k)) {
              report.duplicates += 1;
              continue;
            }
            have.add(k);
            exercises.push({
              id: nextId++,
              deckId: id,
              exercise: structuredClone(exercise),
              tags: cleanTags(tags),
              createdAt: now().toISOString(),
              reviewed: false,
            });
            report.exercisesAdded += 1;
          }
          report.rejected += d.rejected;
          d.decks.forEach((c) => place(c, id));
        };
        pack.decks.forEach((d) => place(d, null));
        pending = null;
        return report;
      }),
    exportPack: (target) =>
      run(() => {
        const build = (d: Deck): unknown => ({
          name: d.name,
          exercises: exercises
            .filter((e) => e.deckId === d.id)
            .map((e) => ({ ...e.exercise, ...(e.tags.length ? { tags: e.tags } : {}) })),
          decks: decks
            .filter((c) => c.parentId === d.id)
            .sort((a, b) => a.position - b.position)
            .map(build),
        });
        const roots =
          target.type === "deck"
            ? [deck(target.id)]
            : decks.filter((d) => d.spaceId === space(target.id).id && d.parentId === null);
        const title = target.type === "deck" ? deck(target.id).name : space(target.id).name;
        const pack = { format: "engram-pack", version: 1, title, decks: roots.map(build) };
        const fileName = `${title}.json`;
        if (typeof URL.createObjectURL === "function") {
          const url = URL.createObjectURL(
            new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" }),
          );
          const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
          a.click();
          URL.revokeObjectURL(url);
        }
        return fileName;
      }),

    mediaUrl: (name) => media.get(name) ?? "",
  };
}

function remove<T>(items: T[], gone: (item: T) => boolean) {
  for (let i = items.length - 1; i >= 0; i--) if (gone(items[i] as T)) items.splice(i, 1);
}
