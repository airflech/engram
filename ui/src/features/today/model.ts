import { t } from "../../i18n";
import type { Retention } from "../../design-system/retention";
import type { Ink } from "../../design-system/ink";
import type { Portion, TodaySummary as CoreSummary } from "../../lib/bindings";
import { average } from "../../design-system/print";
import { strokesOf, type LibraryStroke } from "../library/print";

export interface FadingExercise {
  id: number;
  prompt: string;
  /** Path to the topic, e.g. ["Биохимия", "Цикл Кребса"]. */
  path: string[];
  retention: Retention;
  ink: Ink;
  /** Days past due; 0 means due today. */
  overdueDays: number;
}

/** What the Today screen shows. */
export interface TodaySummary {
  date: Date;
  dueCount: number;
  minutes: number;
  fading: FadingExercise[];
  goal: { daily: number; done: number; streak: number };
  portion: Portion;
  /** Exercises forgotten in the last week and not recalled since. */
  mistakes: number;
  /** Exercises AI programs added that wait for the learner, and in how many additions. */
  waiting: { exercises: number; batches: number };
  print: LibraryStroke[];
  /** Average recall over everything reviewed; null before the first review. */
  recall: number | null;
}

/** Today view of the core's summary. */
export function toTodayView(summary: CoreSummary, date: Date): TodaySummary {
  const inks = new Map(summary.spaces.flatMap((sp) => sp.decks.map((d) => [d.id, d.ink])));
  return {
    date,
    dueCount: summary.dueCount,
    minutes: summary.minutes,
    fading: summary.fading.map((f) => ({
      id: f.exerciseId,
      prompt: f.prompt,
      path: f.path,
      retention: f.retention,
      ink: inks.get(f.deckId) ?? "blue",
      overdueDays: f.overdueDays,
    })),
    goal: summary.goal,
    portion: summary.portion,
    mistakes: summary.mistakes,
    waiting: summary.waiting,
    print: strokesOf(summary),
    recall: average(summary.print),
  };
}

export { plural } from "../../lib/plural";

/** The counted word alone: "упражнения" of "3 упражнения". */
const word = (counted: string) => counted.replace(/^\S+\s/, "");
export const exercisesWord = (n: number) => word(t().count.exercises(n));
export const minutesWord = (n: number) => word(t().count.minutes(n));
export const daysWord = (n: number) => word(t().count.days(n));

/** "На сегодня 42 упражнения, около 18 минут" */
export const headline = (dueCount: number, minutes: number): string =>
  t().today.headline(dueCount, minutes);

/** When the chosen portion catches up with the backlog, or which one would. */
export function catchUpText(portion: Portion, today: Date): string {
  const w = t().today.portion;
  const by = (days: number) => {
    const date = new Date(today);
    date.setDate(date.getDate() + days);
    return days <= 1
      ? w.tomorrow
      : w.by(new Intl.DateTimeFormat(t().tag, { day: "numeric", month: "long" }).format(date));
  };
  const enough = portion.choices.find((c) => c.days !== null);
  if (portion.minutes === 0) return w.allBehind;
  const chosen = portion.choices.find((c) => c.minutes === portion.minutes);
  if (chosen && chosen.days !== null) return w.catchesUp(portion.minutes, by(chosen.days));
  const largest = portion.choices.at(-1)?.minutes ?? portion.minutes;
  return enough
    ? w.tooSmall(portion.minutes, enough.minutes, by(enough.days ?? 0))
    : w.noneEnough(largest);
}

export const overdueText = (days: number): string => t().today.overdue(days);

export function formatDay(date: Date): string {
  const s = new Intl.DateTimeFormat(t().tag, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "12 из 20 ответов на сегодня", or the goal met. */
export const goalText = (goal: { daily: number; done: number }): string =>
  t().today.goalText(goal.done, goal.daily);

export const streakText = (streak: number): string => t().today.streak(streak);
