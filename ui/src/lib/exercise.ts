import { blanked } from "./cloze";
import type { Content, ExerciseKind } from "./bindings";

/** One line that names an exercise in lists without giving the answer away. */
export function previewText(content: Content): string {
  switch (content.kind) {
    case "flashcard":
      return content.front;
    case "cloze":
      return blanked(content.text);
    case "true_false":
      return content.statement;
    case "image_occlusion":
      return "Подписи на изображении";
    default:
      return content.prompt;
  }
}

export interface KindInfo {
  kind: ExerciseKind;
  label: string;
  description: string;
  /** Kinds that need features not built yet are listed but not offered. */
  available: boolean;
}

export const KINDS: readonly KindInfo[] = [
  {
    kind: "flashcard",
    label: "Карточка",
    description: "Вопрос и ответ: вспомнить и оценить себя",
    available: true,
  },
  {
    kind: "cloze",
    label: "Пропуски",
    description: "Текст, в котором нужно вспомнить скрытые слова",
    available: true,
  },
  {
    kind: "multiple_choice",
    label: "Выбор",
    description: "Один или несколько верных вариантов",
    available: true,
  },
  {
    kind: "true_false",
    label: "Верно или нет",
    description: "Оценить утверждение",
    available: true,
  },
  {
    kind: "type_in",
    label: "Ввод ответа",
    description: "Напечатать ответ, мелкие опечатки прощаются",
    available: true,
  },
  {
    kind: "ordering",
    label: "Порядок",
    description: "Расставить шаги или события по порядку",
    available: true,
  },
  {
    kind: "matching",
    label: "Пары",
    description: "Соединить понятия с их значениями",
    available: true,
  },
  {
    kind: "categorize",
    label: "Группы",
    description: "Разложить элементы по категориям",
    available: true,
  },
  {
    kind: "free_recall",
    label: "Объяснение",
    description: "Рассказать своими словами и сравнить с образцом",
    available: true,
  },
  {
    kind: "image_occlusion",
    label: "Схема",
    description: "Скрыть подписи на рисунке. Появится вместе с изображениями",
    available: false,
  },
];

export const kindLabel = (kind: ExerciseKind) => KINDS.find((k) => k.kind === kind)?.label ?? kind;
