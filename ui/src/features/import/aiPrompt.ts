import en from "../../../../docs/ai-prompt.en.md?raw";
import ru from "../../../../docs/ai-prompt.md?raw";
import { locale } from "../../i18n";

/** The request to give an AI chat, in the interface language, with the topic and size filled in. */
export function aiPrompt(topic: string, count: number): string {
  if (locale() === "en")
    return en.replace("[TOPIC]", topic.trim() || "[TOPIC]").replace("[COUNT]", String(count));
  return ru.replace("[ТЕМА]", topic.trim() || "[ТЕМА]").replace("[КОЛИЧЕСТВО]", String(count));
}
