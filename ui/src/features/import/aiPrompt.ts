import en from "../../../../docs/ai-prompt.en.md?raw";
import ru from "../../../../docs/ai-prompt.md?raw";
import { locale } from "../../i18n";

const templates = {
  ru: {
    text: ru,
    topic: "[ТЕМА]",
    count: "[КОЛИЧЕСТВО]",
    material: /\[МАТЕРИАЛ[^\]]*\]/,
    byMaterial: "определи по материалу",
    noMaterial: "нет. Опирайся на общепринятые знания и не включай то, в чём не уверен.",
  },
  en: {
    text: en,
    topic: "[TOPIC]",
    count: "[COUNT]",
    material: /\[MATERIAL[^\]]*\]/,
    byMaterial: "work it out from the material",
    noMaterial:
      "none. Rely on well-established knowledge and leave out anything you are unsure of.",
  },
};

/** The request to give an AI chat, in the interface language, with the topic and size filled in. */
export function aiPrompt(topic: string, count: number): string {
  const w = templates[locale()];
  // Functions, because "$&" in a plain replacement string has a meaning.
  return w.text
    .replace(w.topic, () => topic.trim() || w.topic)
    .replace(w.count, () => String(count));
}

/** The whole request for a model asked from the app, with nothing left to fill in. */
export function fullPrompt(topic: string, count: number, material: string): string {
  const w = templates[locale()];
  return w.text
    .replace(w.count, () => String(count))
    .replace(w.material, () => material.trim() || w.noMaterial)
    .replace(w.topic, () => topic.trim() || w.byMaterial);
}
