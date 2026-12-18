import { plural } from "../../lib/plural";

export const exercises = (n: number) =>
  `${n} ${plural(n, "упражнение", "упражнения", "упражнений")}`;
export const topics = (n: number) => `${n} ${plural(n, "тема", "темы", "тем")}`;
export const pictures = (n: number) => `${n} ${plural(n, "картинка", "картинки", "картинок")}`;

/** "Не войдёт 1 упражнение", "не войдут 3 упражнения". */
export const leftOut = (n: number) =>
  `${plural(n, "не войдёт", "не войдут", "не войдут")} ${exercises(n)}`;

export const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
