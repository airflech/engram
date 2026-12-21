import {
  Channel,
  convertFileSrc,
  invoke,
  isTauri,
  type InvokeArgs,
  type InvokeOptions,
} from "@tauri-apps/api/core";
import type {
  AiSetup,
  Backup,
  Answer,
  AnswerResult,
  AppInfo,
  BatchId,
  BatchView,
  CommandError,
  Connection,
  DeckId,
  ErrorKind,
  Exercise,
  ExerciseId,
  ExerciseView,
  ExportTarget,
  ImportPreview,
  ImportReport,
  ImportTarget,
  Ink,
  IntervalPreview,
  McpAccess,
  MediaInfo,
  Issue,
  QueueCard,
  Service,
  SpaceId,
  Stats,
  TodaySummary,
  UndoReport,
  UndoView,
  WaitingBatch,
} from "./bindings";

export type * from "./bindings";

/** A failed command, carrying the backend's structured error. */
export class ApiError extends Error {
  readonly kind: ErrorKind;
  readonly issues: Issue[];

  constructor(error: CommandError) {
    super(error.message);
    this.name = "ApiError";
    this.kind = error.kind;
    this.issues = error.issues;
  }
}

function isCommandError(value: unknown): value is CommandError {
  return typeof value === "object" && value !== null && "kind" in value && "message" in value;
}

/** Call a command; backend errors arrive as `ApiError`. */
async function call<T>(command: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  try {
    return await (options ? invoke<T>(command, args, options) : invoke<T>(command, args));
  } catch (error) {
    if (isCommandError(error)) throw new ApiError(error);
    throw new ApiError({ kind: "internal", message: String(error), issues: [] });
  }
}

/** Local midnight as an ISO instant: the start of the learner's day. */
export function startOfDay(now: Date = new Date()): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
}

/**
 * Ask the Rust side for app info. Outside the desktop shell (the browser
 * during UI development, or tests) there is no backend, so return null.
 */
export async function getAppInfo(): Promise<AppInfo | null> {
  if (!isTauri()) return null;
  return call<AppInfo>("app_info");
}

export const api = {
  todaySummary: (now?: Date) => call<TodaySummary>("today_summary", { dayStart: startOfDay(now) }),
  /** Today's portion, or with `more` another one after it. */
  todayQueue: (now?: Date, more = false) =>
    call<QueueCard[]>("today_queue", { dayStart: startOfDay(now), more }),
  /** Minutes a day to review; 0 takes everything at once. */
  setPortion: (minutes: number) => call<null>("set_portion", { minutes }),
  /** Every exercise of a topic and its subtopics, for review before an exam. */
  deckQueue: (deckId: DeckId) => call<QueueCard[]>("deck_queue", { deckId }),
  /** Exercises forgotten in the last week and not recalled since. */
  mistakesQueue: (now?: Date) => call<QueueCard[]>("mistakes_queue", { dayStart: startOfDay(now) }),
  stats: (now?: Date) => call<Stats>("stats", { dayStart: startOfDay(now) }),
  /** Answers a day to aim for; 0 turns the goal off. */
  setDailyGoal: (goal: number) => call<null>("set_daily_goal", { goal }),
  /** New exercises a day in the review; 0 leaves only repeats. */
  newPerDay: () => call<number>("new_per_day"),
  setNewPerDay: (count: number) => call<null>("set_new_per_day", { count }),
  /** Copies of the library, newest first; one is made automatically each day. */
  listBackups: () => call<Backup[]>("list_backups"),
  createBackup: () => call<Backup>("create_backup"),
  /** Replace the library with a backup; the library as it was is backed up first. */
  restoreBackup: (name: string) => call<null>("restore_backup", { name }),
  answer: (id: ExerciseId, answer: Answer, durationMs: number) =>
    call<AnswerResult>("answer", { id, answer, durationMs: Math.max(0, Math.round(durationMs)) }),
  /** Take back the last answer, which must be to this exercise. */
  undoAnswer: (id: ExerciseId) => call<null>("undo_answer", { id }),
  previewIntervals: (id: ExerciseId) => call<IntervalPreview[]>("preview_intervals", { id }),

  createSpace: (name: string) => call<SpaceId>("create_space", { name }),
  renameSpace: (id: SpaceId, name: string) => call<null>("rename_space", { id, name }),
  deleteSpace: (id: SpaceId) => call<null>("delete_space", { id }),

  createDeck: (spaceId: SpaceId, parentId: DeckId | null, name: string) =>
    call<DeckId>("create_deck", { spaceId, parentId, name }),
  setDeckInk: (id: DeckId, ink: Ink) => call<null>("set_deck_ink", { id, ink }),
  renameDeck: (id: DeckId, name: string) => call<null>("rename_deck", { id, name }),
  moveDeck: (id: DeckId, parentId: DeckId | null) => call<null>("move_deck", { id, parentId }),
  deleteDeck: (id: DeckId) => call<null>("delete_deck", { id }),

  listExercises: (deckId: DeckId) => call<ExerciseView[]>("list_exercises", { deckId }),
  getExercise: (id: ExerciseId) => call<ExerciseView>("get_exercise", { id }),
  addExercise: (deckId: DeckId, exercise: Exercise, tags: string[] = []) =>
    call<ExerciseId>("add_exercise", { deckId, exercise, tags }),
  updateExercise: (id: ExerciseId, exercise: Exercise) =>
    call<null>("update_exercise", { id, exercise }),
  moveExercise: (id: ExerciseId, deckId: DeckId) => call<null>("move_exercise", { id, deckId }),
  deleteExercise: (id: ExerciseId) => call<null>("delete_exercise", { id }),
  setTags: (id: ExerciseId, tags: string[]) => call<null>("set_tags", { id, tags }),
  listTags: () => call<string[]>("list_tags"),

  /** Store a picture; the bytes travel as the raw request body. */
  addMedia: (bytes: Uint8Array) => call<MediaInfo>("add_media", bytes),
  /** Read a file to import and keep it until `importPending`; returns what it holds. */
  readImport: async (file: File) =>
    call<ImportPreview>("read_import", new Uint8Array(await file.arrayBuffer()), {
      headers: { "x-file-name": encodeURIComponent(file.name) },
    }),
  /** Same as `readImport` for pack text pasted from an AI chat. */
  readImportText: (text: string) => call<ImportPreview>("read_import_text", { text }),
  importPending: (target: ImportTarget) => call<ImportReport>("import_pending", { target }),
  /** Ask where to save a `.engram` pack; the saved file name, or null if cancelled. */
  exportPack: (target: ExportTarget) => call<string | null>("export_pack", { target }),

  /** The AI model exercises are asked from; null until one is chosen. */
  aiSetup: () => call<AiSetup | null>("ai_setup"),
  /** Models a service offers. Without `key`, the one saved for this address is used. */
  aiModels: (service: Service, key: string | null) => call<string[]>("ai_models", { service, key }),
  /** Choose the model; false if the system can keep the key only until the app closes. */
  saveAi: (service: Service, model: string, key: string | null) =>
    call<boolean>("save_ai", { service, model, key }),
  forgetAi: () => call<null>("forget_ai"),
  /** Have the model write a pack and keep it until `importPending`. */
  aiGenerate: (prompt: string, onProgress: (exercises: number) => void) =>
    call<ImportPreview>("ai_generate", { prompt, progress: new Channel<number>(onProgress) }),
  /** Stop the writing in progress, if any; it fails with `stopped`. */
  aiStop: () => call<null>("ai_stop"),

  /** A number that changes when an AI program changed the library. */
  outsideChanges: () => call<number>("outside_changes"),
  /** What AI programs connected over MCP may do. */
  mcpAccess: () => call<McpAccess>("mcp_access"),
  setMcpAccess: (access: McpAccess) => call<null>("set_mcp_access", { access }),
  /** What to paste into the settings of an AI program. */
  mcpConnection: () => call<Connection>("mcp_connection"),
  /** Additions of AI programs that are in the library, newest first. */
  mcpBatches: () => call<BatchView[]>("mcp_batches"),
  /** What `undoMcpBatch` would remove; changes nothing. */
  previewMcpUndo: (id: BatchId) => call<UndoView>("preview_mcp_undo", { id }),
  /** Without `everything`, exercises the learner answered or changed stay. */
  undoMcpBatch: (id: BatchId, everything: boolean) =>
    call<UndoReport>("undo_mcp_batch", { id, everything }),
  /** Additions that wait for the learner, oldest first. */
  mcpWaiting: () => call<WaitingBatch[]>("mcp_waiting"),
  /** Let an addition in, except the exercises at positions `without`; returns how many entered. */
  acceptMcpBatch: (id: BatchId, without: number[]) =>
    call<number>("accept_mcp_batch", { id, without }),
  discardMcpBatch: (id: BatchId) => call<null>("discard_mcp_batch", { id }),

  /** URL of a stored picture on the app's `media:` protocol. */
  mediaUrl: (name: string) => convertFileSrc(name, "media"),
} as const;
