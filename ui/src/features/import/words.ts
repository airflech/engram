import { t } from "../../i18n";

export const exercises = (n: number) => t().count.exercises(n);
export const topics = (n: number) => t().count.topics(n);
export const pictures = (n: number) => t().count.pictures(n);
/** "не войдёт 1 упражнение" */
export const leftOut = (n: number) => t().import.leftOut(n);
export const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
