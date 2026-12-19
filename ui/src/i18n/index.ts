/**
 * Interface language. Messages are looked up at render time with `t()`;
 * changing the language re-renders the whole app (see LocaleProvider).
 */
import { en } from "./en";
import { ru, type Messages } from "./ru";

export type { Messages };
export type Locale = "ru" | "en";
export const LOCALES: { value: Locale; label: string }[] = [
  { value: "ru", label: "Русский" },
  { value: "en", label: "English" },
];

const MESSAGES: Record<Locale, Messages> = { ru, en };
const KEY = "engram.locale";

let current: Locale = "ru";

/** Messages of the current language. */
export const t = (): Messages => MESSAGES[current];
export const locale = (): Locale => current;

export function setLocale(next: Locale) {
  current = next;
  if (typeof document !== "undefined") document.documentElement.lang = next;
}

/** The saved choice, else Russian for speakers of related languages, else English. */
export function preferredLocale(): Locale {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "ru" || saved === "en") return saved;
  } catch {
    // Storage may be unavailable; fall back to the system language.
  }
  const langs =
    typeof navigator === "undefined" ? [] : [...navigator.languages, navigator.language];
  return langs.some((l) => /^(ru|uk|be|kk)\b/i.test(l ?? "")) ? "ru" : "en";
}

export function saveLocale(next: Locale) {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Not saved; the choice lasts until the app closes.
  }
}
