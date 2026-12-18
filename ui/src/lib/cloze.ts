/** Cloze text: `{{c1::answer::hint}}` or `{{answer}}`. Mirrors engram-core's parser for previews. */
export type ClozeSegment =
  | { type: "text"; text: string }
  | { type: "gap"; answer: string; hint: string | null; group: number };

const GAP = /\{\{(?:c(\d+)::)?(.*?)(?:::(.*?))?\}\}/gs;

export function parseCloze(text: string): ClozeSegment[] {
  const out: ClozeSegment[] = [];
  let last = 0;
  let next = 1;
  for (const m of text.matchAll(GAP)) {
    if (m.index > last) out.push({ type: "text", text: text.slice(last, m.index) });
    const group = m[1] ? Number(m[1]) : next;
    next = Math.max(next, group + 1);
    out.push({ type: "gap", answer: m[2] ?? "", hint: m[3]?.trim() || null, group });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

/** The next free group number, for wrapping a new gap. */
export function nextGroup(text: string): number {
  return Math.max(0, ...parseCloze(text).map((s) => (s.type === "gap" ? s.group : 0))) + 1;
}

/** Text with gaps replaced by blanks, hints shown in brackets. */
export function blanked(text: string, blank = "____"): string {
  return parseCloze(text)
    .map((s) => (s.type === "text" ? s.text : s.hint ? `${blank} (${s.hint})` : blank))
    .join("");
}
