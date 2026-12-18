import { useEffect, useLayoutEffect, useRef } from "react";

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/**
 * Run `action` when `key` is pressed outside text fields and dialogs.
 * `mod` requires Cmd (macOS) or Ctrl and also works inside fields.
 */
export function useShortcut(key: string, action: () => void, { mod = false, enabled = true } = {}) {
  const latest = useRef(action);
  useLayoutEffect(() => {
    latest.current = action;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== key.toLowerCase() || e.altKey || e.defaultPrevented) return;
      const modDown = e.metaKey || e.ctrlKey;
      if (mod !== modDown) return;
      if (!mod && (typing(e.target) || document.querySelector("dialog[open]"))) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key, mod, enabled]);
}
