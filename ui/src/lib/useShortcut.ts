import { useEffect, useLayoutEffect, useRef } from "react";
import { isKey } from "./keys";

const NOT_TEXT = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "range",
  "color",
  "file",
]);

/** Keys go to the field: text inputs, text areas, selects and editable text. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["TEXTAREA", "SELECT"].includes(target.tagName) ||
    (target instanceof HTMLInputElement && !NOT_TEXT.has(target.type)));

/** Enter and Space already press a focused button or link; a shortcut must not press twice. */
const activates = (e: KeyboardEvent) =>
  (e.key === "Enter" || e.key === " ") &&
  e.target instanceof HTMLElement &&
  (e.target.tagName === "BUTTON" || e.target.tagName === "A" || e.target.tagName === "SUMMARY");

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
      if (!isKey(e, key) || e.altKey || e.defaultPrevented) return;
      const modDown = e.metaKey || e.ctrlKey;
      if (mod !== modDown) return;
      if (!mod && (typing(e.target) || activates(e) || document.querySelector("dialog[open]")))
        return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key, mod, enabled]);
}
