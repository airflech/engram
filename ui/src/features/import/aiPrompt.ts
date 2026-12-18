import template from "../../../../docs/ai-prompt.md?raw";

/** The request to give an AI chat, with the topic and size filled in. */
export function aiPrompt(topic: string, count: number): string {
  return template
    .replace("[ТЕМА]", topic.trim() || "[ТЕМА]")
    .replace("[КОЛИЧЕСТВО]", String(count));
}
