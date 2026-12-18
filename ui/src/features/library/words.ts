const plural = (n: number, one: string, few: string, many: string) => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};

export const exercisesCount = (n: number) =>
  `${n} ${plural(n, "упражнение", "упражнения", "упражнений")}`;
export const subtopicsCount = (n: number) => `${n} ${plural(n, "подтема", "подтемы", "подтем")}`;
export const topicsCount = (n: number) => `${n} ${plural(n, "тема", "темы", "тем")}`;
