import { invoke, isTauri } from "@tauri-apps/api/core";

/** What the Rust side reports about itself. Mirrors `AppInfo` in src-tauri. */
export interface AppInfo {
  version: string;
  schemaVersion: number;
  spaces: number;
}

/**
 * Ask the Rust side for app info. Outside the desktop shell (the browser
 * during UI development, or tests) there is no backend, so return null.
 */
export async function getAppInfo(): Promise<AppInfo | null> {
  if (!isTauri()) return null;
  return invoke<AppInfo>("app_info");
}
