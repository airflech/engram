import type { ThemeName } from "./palette";

export type ThemePreference = ThemeName | "system";

const query = "(prefers-color-scheme: dark)";

/** Resolve a preference to a concrete theme using the OS setting. */
export function resolveTheme(pref: ThemePreference, systemDark: boolean): ThemeName {
  if (pref === "system") return systemDark ? "dark" : "light";
  return pref;
}

/**
 * Apply a theme to the document and, for "system", follow OS changes.
 * Returns a function that stops following.
 */
export function applyTheme(
  pref: ThemePreference,
  root: HTMLElement = document.documentElement,
): () => void {
  const media = window.matchMedia(query);
  const set = () => {
    root.dataset.theme = resolveTheme(pref, media.matches);
  };
  set();
  if (pref !== "system") return () => {};
  media.addEventListener("change", set);
  return () => media.removeEventListener("change", set);
}
