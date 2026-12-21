const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** How to show a shortcut with the system's main modifier: ⌘K or Ctrl K. */
export const withMod = (key: string, mac = MAC) =>
  mac ? `⌘${key === "Enter" ? "↵" : key}` : `Ctrl ${key}`;

/**
 * Whether the event is a press of `key`. In a layout without Latin letters
 * (Russian, Greek), the K key types "л", so the key's place decides there.
 */
export function isKey(e: KeyboardEvent, key: string): boolean {
  if (e.key.toLowerCase() === key.toLowerCase()) return true;
  return (
    /^[a-z]$/i.test(key) &&
    e.key.length === 1 &&
    /\p{L}/u.test(e.key) &&
    !/\p{Script=Latin}/u.test(e.key) &&
    e.code === `Key${key.toUpperCase()}`
  );
}
