import type { Protocol, Service } from "../../lib/bindings";

export interface KnownService {
  id: string;
  /** Null for the learner's own address. */
  name: string | null;
  protocol: Protocol;
  baseUrl: string;
  /** Where its keys are made; none for models on this computer. */
  keys?: string;
  local?: boolean;
}

export const CUSTOM = "custom";

/** Services with a ready address. Anything else that speaks OpenAI's format goes under "other". */
export const SERVICES: readonly KnownService[] = [
  {
    id: "claude",
    name: "Claude",
    protocol: "claude",
    baseUrl: "https://api.anthropic.com/v1",
    keys: "platform.claude.com",
  },
  {
    id: "openai",
    name: "ChatGPT",
    protocol: "open_ai",
    baseUrl: "https://api.openai.com/v1",
    keys: "platform.openai.com",
  },
  {
    id: "gemini",
    name: "Gemini",
    protocol: "open_ai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    keys: "aistudio.google.com",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    protocol: "open_ai",
    baseUrl: "https://openrouter.ai/api/v1",
    keys: "openrouter.ai",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    protocol: "open_ai",
    baseUrl: "https://api.deepseek.com/v1",
    keys: "platform.deepseek.com",
  },
  {
    id: "ollama",
    name: "Ollama",
    protocol: "open_ai",
    baseUrl: "http://localhost:11434/v1",
    local: true,
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    protocol: "open_ai",
    baseUrl: "http://localhost:1234/v1",
    local: true,
  },
  { id: CUSTOM, name: null, protocol: "open_ai", baseUrl: "" },
];

const custom = SERVICES[SERVICES.length - 1] as KnownService;

export const byId = (id: string) => SERVICES.find((x) => x.id === id) ?? custom;
export const known = (service: Service) =>
  SERVICES.find((x) => x.baseUrl === service.baseUrl) ?? custom;

/** The host requests go to, to tell the learner where their text is sent. */
export function hostOf(service: Service): string {
  try {
    return new URL(service.baseUrl).host;
  } catch {
    return service.baseUrl;
  }
}
