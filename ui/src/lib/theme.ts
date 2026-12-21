import { isTauri } from "@tauri-apps/api/core";
import { applyTheme, type ThemePreference } from "../design-system/theme";

const KEY = "engram.theme";

export function savedTheme(): ThemePreference {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

/** The window's own frame follows too, or a dark app sits in a light title bar. */
async function themeWindow(pref: ThemePreference) {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setTheme(pref === "system" ? null : pref);
}

let stopFollowing = () => {};

/** Show the app in this theme from now on, without saving the choice. */
export function showTheme(pref: ThemePreference) {
  stopFollowing();
  stopFollowing = applyTheme(pref);
  if (isTauri()) themeWindow(pref).catch(() => {});
}

export function chooseTheme(pref: ThemePreference) {
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    // Not saved; the choice lasts until the app closes.
  }
  showTheme(pref);
}
