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
export const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["TEXTAREA", "SELECT"].includes(target.tagName) ||
    (target instanceof HTMLInputElement && !NOT_TEXT.has(target.type)));

/** Text the field could undo itself, so Ctrl+Z belongs to it. */
const hasText = (target: EventTarget | null) =>
  typing(target) &&
  (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
  !target.readOnly &&
  target.value !== "";

/** Enter and Space already press a focused button or link; a shortcut must not press twice. */
const activates = (e: KeyboardEvent) =>
  (e.key === "Enter" || e.key === " ") &&
  e.target instanceof HTMLElement &&
  (e.target.tagName === "BUTTON" || e.target.tagName === "A" || e.target.tagName === "SUMMARY");

/**
 * Run `action` when `key` is pressed outside text fields and dialogs.
 * `mod` requires Cmd (macOS) or Ctrl and also works inside fields; with
 * `yieldToText` a field that has text keeps the key for itself.
 */
export function useShortcut(
  key: string,
  action: () => void,
  { mod = false, enabled = true, yieldToText = false } = {},
) {
  const latest = useRef(action);
  useLayoutEffect(() => {
    latest.current = action;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      // A key held down is one press, or it would run through screen after screen.
      if (e.repeat || !isKey(e, key) || e.altKey || e.defaultPrevented) return;
      const modDown = e.metaKey || e.ctrlKey;
      if (mod !== modDown) return;
      if (!mod && (typing(e.target) || activates(e) || document.querySelector("dialog[open]")))
        return;
      if (yieldToText && hasText(e.target)) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key, mod, enabled, yieldToText]);
}
