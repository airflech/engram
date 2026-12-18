import { plural } from "../../lib/plural";

export const exercisesCount = (n: number) =>
  `${n} ${plural(n, "упражнение", "упражнения", "упражнений")}`;
export const subtopicsCount = (n: number) => `${n} ${plural(n, "подтема", "подтемы", "подтем")}`;
export const topicsCount = (n: number) => `${n} ${plural(n, "тема", "темы", "тем")}`;
