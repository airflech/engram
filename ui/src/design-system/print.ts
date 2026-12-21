/**
 * Geometry of the memory print. One line winds outwards from the core and
 * every exercise owns a stretch of it, so the print grows with the library.
 */

/** Stroke width and the distance between turns, in drawing units. */
export const STROKE = 7.8;
const PITCH = 13.2;
/** Length of the line one stroke owns, gap included. */
const EACH = 76;
/** More strokes than this read as noise, so exercises share one. */
export const MAX_STROKES = 300;
/** Below this recall a line starts to crumble; it is also when a review is due. */
export const WHOLE = 0.9;
/** A print of a few strokes is not blown up beyond this view. */
const MIN_VIEW = 190;

type Point = readonly [x: number, y: number, along: number];

function spiral(length: number): Point[] {
  const points: Point[] = [];
  let along = 0;
  let angle = 1.2;
  let last: Point | undefined;
  while (along < length) {
    const r = 3 + (PITCH * angle) / (2 * Math.PI);
    // The wobble stops changing with size, so a large print stays upright.
    const drift = Math.min(r, 130);
    const wide =
      r *
      (1 +
        0.055 * Math.sin(2 * angle + 0.8 + drift * 0.006) +
        0.02 * Math.sin(3 * angle + 2.4 - drift * 0.008));
    const x = wide * Math.cos(angle) * 0.84;
    const y = wide * Math.sin(angle) * 1.14;
    if (last) along += Math.hypot(x - last[0], y - last[1]);
    last = [x, y, along];
    points.push(last);
    angle += Math.min(0.12, 3 / (r + 4));
  }
  return points;
}

const f = (v: number) => v.toFixed(1);
const pathOf = (points: readonly Point[], scale = 1) =>
  `M${points.map(([x, y]) => `${f(x * scale)} ${f(y * scale)}`).join("L")}`;

export interface Stroke {
  d: string;
  length: number;
}

export interface Drawing {
  strokes: Stroke[];
  viewBox: string;
}

const drawings = new Map<number, Drawing>();

/** The print of `count` strokes. Kept, since the same few sizes are drawn again and again. */
export function draw(count: number): Drawing {
  const known = drawings.get(count);
  if (known) return known;
  const points = spiral(EACH * count);
  const strokes: Stroke[] = [];
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  let k = 0;
  for (let i = 0; i < count; i++) {
    // Round caps stick out of both ends; leave them room.
    const from = i * EACH + STROKE / 2 + 2;
    const to = (i + 1) * EACH - STROKE / 2 - 2;
    const own: Point[] = [];
    for (; k < points.length; k++) {
      const p = points[k] as Point;
      if (p[2] > to) break;
      if (p[2] >= from) own.push(p);
    }
    for (const [x, y] of own) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    strokes.push({ d: pathOf(own), length: (own.at(-1)?.[2] ?? 0) - (own[0]?.[2] ?? 0) });
  }
  const width = Math.max(count ? right - left + STROKE * 2 : 0, MIN_VIEW * 0.76);
  const height = Math.max(count ? bottom - top + STROKE * 2 : 0, MIN_VIEW);
  const [cx, cy] = count ? [(left + right) / 2, (top + bottom) / 2] : [0, 0];
  const drawing = {
    strokes,
    viewBox: [cx - width / 2, cy - height / 2, width, height].map(f).join(" "),
  };
  if (drawings.size > 40) drawings.clear();
  drawings.set(count, drawing);
  return drawing;
}

/**
 * Dash pattern of a line at `retention`: solid as far as the memory holds,
 * then dots. Undefined for a whole line.
 */
export function crumble(
  retention: number,
  length: number,
  width: number = STROKE,
): string | undefined {
  if (retention >= WHOLE) return undefined;
  const gap = width * 1.56;
  let at = Math.max(0.01, Math.max(0, retention) * length * 0.85);
  const dashes = [f(at)];
  for (; at + gap < length - 1; at += gap) dashes.push(f(gap), "0.01");
  return `${dashes.join(" ")} 9999`;
}

/** A small print of one line, for a topic in a list. */
export const MINI_WIDTH = 4.6;
export const mini: Stroke = (() => {
  const points = spiral(190);
  return { d: pathOf(points, 0.62), length: 190 * 0.62 };
})();

export interface Traced {
  id: number;
  deckId: number;
  retention: number | null;
}

/**
 * Exercises as strokes: one each while they fit, otherwise neighbours of one
 * topic share a stroke that shows their average.
 */
export function gather<T extends Traced>(items: readonly T[], max = MAX_STROKES): T[][] {
  const size = Math.max(1, Math.ceil(items.length / max));
  const groups: T[][] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.length < size && last[0]?.deckId === item.deckId) last.push(item);
    else groups.push([item]);
  }
  return groups;
}

/** Average recall of what was reviewed; null while nothing was. */
export function average(items: readonly { retention: number | null }[]): number | null {
  const known = items.flatMap((x) => (x.retention === null ? [] : [x.retention]));
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
}
