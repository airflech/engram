// Generated from the Rust types by `UPDATE_BINDINGS=1 cargo test -p engram-app bindings`.
// Do not edit by hand.

export type AiSetup = { service: Service, model: string, 
/**
 * A key is saved for this service.
 */
hasKey: boolean, };

export type Answer = { "type": "response", response: Response, confidence: Confidence | null, } | { "type": "self_rated", rating: Rating, };

export type AnswerResult = { 
/**
 * Automatic grading, if the kind is auto-graded.
 */
outcome: Outcome | null, rating: Rating, nextDue: string, };

export type AppInfo = { version: string, schemaVersion: number, spaces: number, };

export type Backup = { 
/**
 * File name inside the backup folder; identifies the backup.
 */
name: string, createdAt: string, bytes: number, };

export type BatchId = number;

export type BatchView = { id: BatchId, 
/**
 * What the program calls itself; empty if it did not say.
 */
client: string, createdAt: string, 
/**
 * Exercises of it still in the library.
 */
exercises: number, 
/**
 * Topics created for it that are still there.
 */
topics: number, 
/**
 * Where they are: the space, then topics from the top.
 */
places: Array<Array<string>>, };

export type Category = { name: string, items: Array<string>, };

export type ChoiceOption = { text: string, correct: boolean, };

export type CommandError = { kind: ErrorKind, 
/**
 * Developer-facing detail; the UI words its own message from `kind`.
 */
message: string, 
/**
 * Field-level problems for `invalid_exercise`.
 */
issues: Array<Issue>, };

export type Confidence = "guess" | "likely" | "sure";

export type Connection = { 
/**
 * JSON with `mcpServers`, as most programs take it.
 */
config: string, 
/**
 * Command for Claude Code; absent on Windows, where shells disagree on quoting.
 */
command: string | null, 
/**
 * The app runs from a temporary place: move it first.
 */
temporary: boolean, };

export type Content = { "kind": "flashcard", front: string, back: string, 
/**
 * Also ask back → front.
 */
reversible: boolean, } | { "kind": "cloze", text: string, } | { "kind": "multiple_choice", prompt: string, options: Array<ChoiceOption>, } | { "kind": "true_false", statement: string, answer: boolean, } | { "kind": "type_in", prompt: string, 
/**
 * Every accepted answer; the first is shown as the reference.
 */
answers: Array<string>, } | { "kind": "ordering", prompt: string, 
/**
 * Items in the correct order.
 */
items: Array<string>, } | { "kind": "matching", prompt: string, pairs: Array<Pair>, } | { "kind": "categorize", prompt: string, categories: Array<Category>, } | { "kind": "image_occlusion", 
/**
 * Media file name inside the pack or the media store.
 */
image: string, regions: Array<Region>, } | { "kind": "free_recall", prompt: string, 
/**
 * Model answer to compare with.
 */
reference: string, };

export type DeckId = number;

export type DeckSummary = { id: DeckId, parentId: DeckId | null, name: string, depth: number, 
/**
 * Due reviews and available new exercises in this deck itself, whether
 * or not they fit into today's portion.
 */
due: number, 
/**
 * Exercises in this deck itself, not counting sub-decks.
 */
exercises: number, 
/**
 * Average recall now over this deck and its sub-decks; `None` until
 * something in it has been reviewed.
 */
retention: number | null, ink: Ink, };

export type ErrorKind = "not_found" | "duplicate" | "invalid" | "invalid_exercise" | "wrong_answer_type" | "bad_pack" | "ai_address" | "ai_unreachable" | "ai_key" | "ai_not_found" | "ai_limit" | "ai_refused" | "ai_cut_off" | "ai_service" | "stopped" | "internal";

export type Exercise = { 
/**
 * Shown after answering: why the answer is what it is.
 */
explanation?: string | null, 
/**
 * Offered before answering, on request.
 */
hint?: string | null, } & ({ "kind": "flashcard", front: string, back: string, 
/**
 * Also ask back → front.
 */
reversible: boolean, } | { "kind": "cloze", text: string, } | { "kind": "multiple_choice", prompt: string, options: Array<ChoiceOption>, } | { "kind": "true_false", statement: string, answer: boolean, } | { "kind": "type_in", prompt: string, 
/**
 * Every accepted answer; the first is shown as the reference.
 */
answers: Array<string>, } | { "kind": "ordering", prompt: string, 
/**
 * Items in the correct order.
 */
items: Array<string>, } | { "kind": "matching", prompt: string, pairs: Array<Pair>, } | { "kind": "categorize", prompt: string, categories: Array<Category>, } | { "kind": "image_occlusion", 
/**
 * Media file name inside the pack or the media store.
 */
image: string, regions: Array<Region>, } | { "kind": "free_recall", prompt: string, 
/**
 * Model answer to compare with.
 */
reference: string, });

export type ExerciseId = number;

export type ExerciseKind = "flashcard" | "cloze" | "multiple_choice" | "true_false" | "type_in" | "ordering" | "matching" | "categorize" | "image_occlusion" | "free_recall";

export type ExerciseView = { id: ExerciseId, deckId: DeckId, exercise: Exercise, tags: Array<string>, createdAt: string, };

export type ExportTarget = { "type": "deck", id: DeckId, } | { "type": "space", id: SpaceId, };

export type FadingItem = { exerciseId: ExerciseId, prompt: string, 
/**
 * Deck names from the top, e.g. `["Биохимия", "Цикл Кребса"]`.
 */
path: Array<string>, deckId: DeckId, retention: number, 
/**
 * Whole days past due; 0 when due today.
 */
overdueDays: number, };

export type Goal = { 
/**
 * Answers a day the learner aims for; 0 when no goal is set.
 */
daily: number, 
/**
 * Answers given today.
 */
done: number, 
/**
 * Days with at least one answer in the current run, up to today. One
 * missed day a week does not end it; see [`streaks`].
 */
streak: number, };

export type ImportPreview = { title: string, description: string | null, decks: Array<PreviewDeck>, 
/**
 * Exercises that will be imported.
 */
exercises: number, 
/**
 * Exercises left out for problems.
 */
rejected: number, pictures: number, issues: Array<PackIssue>, };

export type ImportReport = { spaceId: SpaceId, decksCreated: number, exercisesAdded: number, 
/**
 * Already in the library, so not added again.
 */
duplicates: number, rejected: number, pictures: number, };

export type ImportTarget = { "type": "space", id: SpaceId, } | { "type": "new_space", name: string, };

export type Ink = "blue" | "red" | "green" | "violet" | "amber";

export type IntervalPreview = { rating: Rating, seconds: number, };

export type Issue = { 
/**
 * Where, e.g. `options[2].text`.
 */
path: string, 
/**
 * What is wrong, in Russian, for the person fixing it.
 */
message: string, };

export type Mark = { exerciseId: ExerciseId, deckId: DeckId, 
/**
 * Recall probability now; `None` until the first review.
 */
retention: number | null, createdAt: string, };

export type Maturity = { 
/**
 * Never answered.
 */
new: number, 
/**
 * Seen for the first time recently or forgotten: in short steps.
 */
learning: number, 
/**
 * Remembered for less than three weeks.
 */
young: number, 
/**
 * Remembered for three weeks or more.
 */
mature: number, };

export type McpAccess = { 
/**
 * Off until the learner turns it on.
 */
enabled: boolean, 
/**
 * Additions wait for the learner before they enter the library.
 */
reviewFirst: boolean, 
/**
 * The topics a program works with, each with its subtopics; `None` for
 * the whole library.
 */
topics: Array<DeckId> | null, };

export type MediaInfo = { 
/**
 * Name to refer to it by: `<sha256>.<ext>`.
 */
name: string, type: MediaType, size: number, };

export type MediaType = "png" | "jpeg" | "webp" | "gif";

export type Outcome = { verdict: Verdict, 
/**
 * Parts answered right, e.g. gaps or pairs.
 */
correct: number, total: number, };

export type PackIssue = { 
/**
 * Where: "Биохимия › Цикл Кребса, упражнение 3".
 */
at: string, 
/**
 * Field inside the exercise, e.g. `options[1].text`; empty for the whole exercise.
 */
path: string, message: string, };

export type Pair = { left: string, right: string, };

export type Portion = { 
/**
 * Minutes a day the learner chose; 0 takes everything at once.
 */
minutes: number, 
/**
 * There is enough work for the choice to matter.
 */
choosable: boolean, 
/**
 * Due exercises left for later, after today's portion.
 */
waiting: number, 
/**
 * Exercises in one more portion when today's is finished; 0 until then.
 */
more: number, 
/**
 * Minutes one more portion takes.
 */
moreMinutes: number, 
/**
 * More is due than a whole portion holds, so new material waits.
 */
behind: boolean, 
/**
 * Average recall now of everything due; `None` with nothing due.
 */
recall: number | null, choices: Array<PortionChoice>, };

export type PortionChoice = { minutes: number, 
/**
 * Days until everything due fits into a portion of this size: 0 is
 * today, `None` when two months are not enough. Only worked out while
 * the learner is behind.
 */
days: number | null, };

export type PreviewDeck = { name: string, exercises: number, rejected: number, decks: Array<PreviewDeck>, };

export type Protocol = "claude" | "open_ai";

export type QueueCard = { exercise: ExerciseView, 
/**
 * Recall probability now; `null` for new material.
 */
retrievability: number | null, };

export type Rating = "again" | "hard" | "good" | "easy";

export type Region = { x: number, y: number, width: number, height: number, label: string, };

export type Response = { "kind": "cloze", answers: Array<string>, } | { "kind": "multiple_choice", selected: Array<number>, } | { "kind": "true_false", answer: boolean, } | { "kind": "type_in", answer: string, } | { "kind": "ordering", order: Array<number>, } | { "kind": "matching", chosen: Array<number>, } | { "kind": "categorize", placement: Array<number>, };

export type Service = { protocol: Protocol, 
/**
 * Address up to the version, e.g. `https://api.openai.com/v1`.
 */
baseUrl: string, };

export type SpaceId = number;

export type SpaceSummary = { id: SpaceId, name: string, 
/**
 * Parents before children, in sidebar order.
 */
decks: Array<DeckSummary>, };

export type Stats = { 
/**
 * Answers per day, oldest first; the last entry is today.
 */
activity: Array<number>, goal: Goal, longestStreak: number, 
/**
 * Answers and minutes spent over the days in `activity`.
 */
reviews: number, minutes: number, 
/**
 * Share of answers in the last 30 days that were remembered, not
 * counting first sight; `None` with nothing to measure.
 */
recall: number | null, 
/**
 * Exercises due each day from today, today including the overdue.
 */
forecast: Array<number>, maturity: Maturity, 
/**
 * Exercises forgotten in the last week and not recalled since.
 */
mistakes: number, };

export type TodaySummary = { 
/**
 * Exercises left in today's portion, reviews and new ones.
 */
dueCount: number, newCount: number, 
/**
 * Estimated minutes for the whole queue, rounded up.
 */
minutes: number, spaces: Array<SpaceSummary>, 
/**
 * Weakest due exercises, weakest first.
 */
fading: Array<FadingItem>, goal: Goal, 
/**
 * How the day's work is portioned out.
 */
portion: Portion, 
/**
 * Exercises forgotten in the last week and not recalled since.
 */
mistakes: number, 
/**
 * Every exercise as a stroke of the memory print, topic by topic in
 * sidebar order.
 */
print: Array<Mark>, 
/**
 * Additions of AI programs that wait for the learner; not counted above.
 */
waiting: Waiting, };

export type UndoReport = { exercises: number, topics: number, 
/**
 * Exercises that stay because the learner answered or changed them.
 */
kept: number, };

export type UndoView = { 
/**
 * Leaving what the learner answered or changed.
 */
untouched: UndoReport, 
/**
 * Everything, with the answers to it.
 */
everything: UndoReport, };

export type Verdict = "correct" | "almost_correct" | "incorrect";

export type Waiting = { exercises: number, 
/**
 * Additions; one may bring a topic and no exercises.
 */
batches: number, };

export type WaitingBatch = { id: BatchId, client: string, createdAt: string, 
/**
 * Where it goes: the space, then topics from the top.
 */
place: Array<string>, 
/**
 * How many topics at the end of `place` do not exist yet.
 */
newTopics: number, 
/**
 * Empty when the program only asked for a topic.
 */
exercises: Array<Exercise>, };
