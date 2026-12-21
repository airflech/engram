import type {
  BatchId,
  BatchView,
  Connection,
  DeckId,
  Exercise,
  ExerciseId,
  McpAccess,
  SpaceId,
  UndoReport,
  Waiting,
  WaitingBatch,
} from "./bindings";
import { ApiError } from "./api";

/** An addition an AI program made before the demo or the test starts. */
export interface SeedBatch {
  id: BatchId;
  client: string;
  createdAt: string;
}

export interface SeedWaiting extends SeedBatch {
  spaceId: SpaceId;
  /** Topic names from the top of the space; missing ones are created on accept. */
  path: string[];
  exercises: Exercise[];
}

/** What the additions of AI programs need from the rest of the library. */
interface Shelf {
  spaces: { id: SpaceId; name: string }[];
  decks: {
    id: DeckId;
    spaceId: SpaceId;
    parentId: DeckId | null;
    name: string;
    position: number;
    batch?: BatchId;
    changed?: boolean;
  }[];
  exercises: {
    id: ExerciseId;
    deckId: DeckId;
    exercise: Exercise;
    tags: string[];
    createdAt: string;
    reviewed: boolean;
    batch?: BatchId;
    changed?: boolean;
  }[];
  newId: () => number;
  pathTo: (id: DeckId) => string[];
  now: () => Date;
  run: <T>(f: () => T) => Promise<T>;
}

const key = (name: string) => name.trim().toLocaleLowerCase("ru");
const missing = (): never => {
  throw new ApiError({ kind: "not_found", message: "batch not found", issues: [] });
};

function remove<T>(items: T[], item: T) {
  const at = items.indexOf(item);
  if (at >= 0) items.splice(at, 1);
}

const CONNECTION: Connection = {
  config: JSON.stringify(
    {
      mcpServers: {
        engram: {
          command: "/Applications/Engram.app/Contents/MacOS/engram-app",
          args: [
            "mcp",
            "--library",
            "/Users/you/Library/Application Support/io.github.airflech.engram/engram.db",
          ],
        },
      },
    },
    null,
    2,
  ),
  command:
    "claude mcp add --scope user engram -- /Applications/Engram.app/Contents/MacOS/engram-app mcp --library '/Users/you/Library/Application Support/io.github.airflech.engram/engram.db'",
  temporary: false,
};

/** The learner's side of AI programs, with the core's rules for undoing and approving. */
export function createMemoryMcp(
  shelf: Shelf,
  seed: { batches?: SeedBatch[]; waiting?: SeedWaiting[]; connection?: Partial<Connection> } = {},
) {
  const { spaces, decks, exercises, run } = shelf;
  let access: McpAccess = { enabled: false, reviewFirst: false, topics: null };
  const waiting: SeedWaiting[] = structuredClone(seed.waiting ?? []);
  const batches: SeedBatch[] = structuredClone(seed.batches ?? []);

  const placeOf = (id: DeckId) => {
    const space = spaces.find((x) => x.id === decks.find((d) => d.id === id)?.spaceId);
    return [space?.name ?? "", ...shelf.pathTo(id)];
  };
  const child = (spaceId: SpaceId, parentId: DeckId | null, name: string) =>
    decks.find(
      (d) => d.spaceId === spaceId && d.parentId === parentId && key(d.name) === key(name),
    );

  const takeBack = (id: BatchId, everything: boolean, dry: boolean): UndoReport => {
    if (!batches.some((b) => b.id === id)) missing();
    const mine = exercises.filter((e) => e.batch === id);
    const gone = mine.filter((e) => everything || !(e.reviewed || e.changed));
    const left = new Set(exercises.filter((e) => !gone.includes(e)).map((e) => e.deckId));
    const goneDecks: Shelf["decks"] = [];
    // Deepest first, so that a topic emptied by this goes too.
    const own = decks.filter((d) => d.batch === id).sort((a, b) => b.id - a.id);
    for (const d of own) {
      const full =
        left.has(d.id) || decks.some((c) => c.parentId === d.id && !goneDecks.includes(c));
      if (!full && (everything || !d.changed)) goneDecks.push(d);
    }
    if (!dry) {
      gone.forEach((e) => remove(exercises, e));
      goneDecks.forEach((d) => remove(decks, d));
      for (const x of [...exercises, ...decks]) if (x.batch === id) delete x.batch;
      batches.splice(
        batches.findIndex((b) => b.id === id),
        1,
      );
    }
    return {
      exercises: gone.length,
      topics: goneDecks.length,
      kept: mine.length - gone.length,
    };
  };

  const summary = (): Waiting => ({
    exercises: waiting.reduce((n, w) => n + w.exercises.length, 0),
    batches: waiting.length,
  });

  const api = {
    outsideChanges: () => run(() => 0),
    mcpAccess: () => run(() => access),
    setMcpAccess: (next: McpAccess) =>
      run(() => {
        access = structuredClone(next);
        return null;
      }),
    mcpConnection: () => run((): Connection => ({ ...CONNECTION, ...seed.connection })),
    mcpBatches: () =>
      run(() =>
        [...batches]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .flatMap((b): BatchView[] => {
            const mine = exercises.filter((e) => e.batch === b.id);
            const topics = decks.filter((d) => d.batch === b.id);
            if (!mine.length && !topics.length) return [];
            const at = [...new Set(mine.map((e) => e.deckId))];
            if (!at.length && topics[0]) at.push(topics[0].id);
            return [
              { ...b, exercises: mine.length, topics: topics.length, places: at.map(placeOf) },
            ];
          }),
      ),
    previewMcpUndo: (id: BatchId) =>
      run(() => ({
        untouched: takeBack(id, false, true),
        everything: takeBack(id, true, true),
      })),
    undoMcpBatch: (id: BatchId, everything: boolean) => run(() => takeBack(id, everything, false)),
    mcpWaiting: () =>
      run(() =>
        waiting.map(({ spaceId, path, ...w }): WaitingBatch => {
          let at: DeckId | null = null;
          let newTopics = 0;
          for (const name of path) {
            const found: DeckId | undefined = newTopics ? undefined : child(spaceId, at, name)?.id;
            if (found === undefined) newTopics += 1;
            else at = found;
          }
          const space = spaces.find((x) => x.id === spaceId)?.name ?? "";
          return { ...w, place: [space, ...path], newTopics };
        }),
      ),
    acceptMcpBatch: (id: BatchId, without: number[]) =>
      run(() => {
        const w = waiting.find((x) => x.id === id) ?? missing();
        const chosen = w.exercises.filter((_, i) => !without.includes(i));
        if (!chosen.length && w.exercises.length)
          throw new ApiError({ kind: "invalid", message: "no exercises chosen", issues: [] });
        let at: DeckId | null = null;
        for (const name of w.path) {
          const found: DeckId | undefined = child(w.spaceId, at, name)?.id;
          if (found !== undefined) {
            at = found;
            continue;
          }
          const position: number = decks.filter(
            (d) => d.spaceId === w.spaceId && d.parentId === at,
          ).length;
          const made: DeckId = shelf.newId();
          decks.push({
            id: made,
            spaceId: w.spaceId,
            parentId: at,
            name: name.trim(),
            position,
            batch: id,
          });
          at = made;
        }
        const deckId = at ?? missing();
        for (const exercise of chosen) {
          exercises.push({
            id: shelf.newId(),
            deckId,
            exercise,
            tags: [],
            createdAt: shelf.now().toISOString(),
            reviewed: false,
            batch: id,
          });
        }
        remove(waiting, w);
        batches.push({ id, client: w.client, createdAt: w.createdAt });
        return chosen.length;
      }),
    discardMcpBatch: (id: BatchId) =>
      run(() => {
        remove(waiting, waiting.find((x) => x.id === id) ?? missing());
        return null;
      }),
  };
  return { api, summary };
}
