import type { MediaType } from "./bindings";

/** Largest picture accepted, as in the core. */
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

/** Picture formats the app shows; matches `MediaType::sniff` in the core. */
export function sniffMedia(b: Uint8Array): MediaType | null {
  const at = (i: number, ...xs: number[]) => xs.every((x, j) => b[i + j] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  if (at(0, 0x47, 0x49, 0x46, 0x38) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61)
    return "gif";
  return null;
}

export const EXTENSION: Record<MediaType, string> = {
  png: "png",
  jpeg: "jpg",
  webp: "webp",
  gif: "gif",
};
export const MIME: Record<MediaType, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

/** A stored picture's name: `<sha256>.<ext>`. */
export function isMediaName(name: string): boolean {
  const m = /^[0-9a-f]{64}\.(png|jpg|webp|gif)$/.exec(name);
  return m !== null;
}

/** Markdown that shows a stored picture. */
export function pictureMarkdown(name: string, alt = ""): string {
  return `![${alt.replace(/[[\]]/g, "")}](media:${name})`;
}

/** Picture files among pasted or dropped items. */
export function pictureFiles(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter((f) => f.type.startsWith("image/"));
}

/**
 * Put text into a controlled field at its caret, as if typed: React sees an
 * ordinary input event, so whichever form owns the field updates its state.
 */
export function insertAtCaret(el: HTMLTextAreaElement | HTMLInputElement, text: string) {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const before = el.value.slice(0, start);
  const pad = before && !/\s$/.test(before) ? " " : "";
  const next = before + pad + text + el.value.slice(end);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, "value")?.set?.call(el, next);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  const caret = start + pad.length + text.length;
  el.setSelectionRange(caret, caret);
}
