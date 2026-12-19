import type { Retention } from "../../design-system/retention";
import type { TodaySummary as CoreSummary } from "../../lib/bindings";

export interface FadingExercise {
  id: number;
  prompt: string;
  /** Path to the topic, e.g. ["Биохимия", "Цикл Кребса"]. */
  path: string[];
  retention: Retention;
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
  /** Exercises forgotten in the last week and not recalled since. */
  mistakes: number;
}

/** Today view of the core's summary. */
export function toTodayView(summary: CoreSummary, date: Date): TodaySummary {
  return {
    date,
    dueCount: summary.dueCount,
    minutes: summary.minutes,
    fading: summary.fading.map((f) => ({
      id: f.exerciseId,
      prompt: f.prompt,
      path: f.path,
      retention: f.retention,
      overdueDays: f.overdueDays,
    })),
    goal: summary.goal,
    mistakes: summary.mistakes,
  };
}

export const plural = (n: number, one: string, few: string, many: string) => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};

export const exercisesWord = (n: number) => plural(n, "упражнение", "упражнения", "упражнений");
export const minutesWord = (n: number) => plural(n, "минута", "минуты", "минут");
/** After "около": genitive case. */
const minutesAfterAbout = (n: number) => plural(n, "минуты", "минут", "минут");
export const daysWord = (n: number) => plural(n, "день", "дня", "дней");

/** "На сегодня 42 упражнения, около 18 минут" */
export function headline(dueCount: number, minutes: number): string {
  if (dueCount === 0) return "На сегодня всё повторено";
  return `На сегодня ${dueCount} ${exercisesWord(dueCount)}, около ${minutes} ${minutesAfterAbout(minutes)}`;
}

export function overdueText(days: number): string {
  if (days <= 0) return "на сегодня";
  return `просрочено на ${days} ${daysWord(days)}`;
}

export function formatDay(date: Date): string {
  const s = new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const answersWord = (n: number) => plural(n, "ответ", "ответа", "ответов");

/** "12 из 20 ответов на сегодня", or the goal met. */
export function goalText(goal: { daily: number; done: number }): string {
  if (goal.done >= goal.daily)
    return `Цель на сегодня выполнена: ${goal.done} ${answersWord(goal.done)}`;
  return `${goal.done} из ${goal.daily} ${plural(goal.daily, "ответа", "ответов", "ответов")} на сегодня`;
}

export function streakText(streak: number): string {
  return streak > 0 ? `${streak} ${daysWord(streak)} подряд` : "";
}
