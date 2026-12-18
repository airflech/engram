import type { Region } from "../../lib/bindings";

/** Smallest region side, as a fraction of the picture. */
export const MIN = 0.02;
const STEP = 0.01;
const BIG_STEP = 0.05;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Keep a region on the picture and at least MIN in size. */
export function fitRegion(r: Region): Region {
  const width = clamp(r.width, MIN, 1);
  const height = clamp(r.height, MIN, 1);
  return {
    ...r,
    width: round(width),
    height: round(height),
    x: round(clamp(r.x, 0, 1 - width)),
    y: round(clamp(r.y, 0, 1 - height)),
  };
}

/** The region spanned by two corner points, in fractions of the picture. */
export function spanned(
  a: { x: number; y: number },
  b: { x: number; y: number },
  label = "",
): Region {
  const x = clamp(Math.min(a.x, b.x), 0, 1);
  const y = clamp(Math.min(a.y, b.y), 0, 1);
  return {
    x: round(x),
    y: round(y),
    width: round(clamp(Math.max(a.x, b.x), 0, 1) - x),
    height: round(clamp(Math.max(a.y, b.y), 0, 1) - y),
    label,
  };
}

/** Arrow keys move a region; with Shift they resize it. */
export function nudged(r: Region, key: string, shift: boolean, big: boolean): Region | null {
  const d = big ? BIG_STEP : STEP;
  const delta: Record<string, [number, number]> = {
    ArrowLeft: [-d, 0],
    ArrowRight: [d, 0],
    ArrowUp: [0, -d],
    ArrowDown: [0, d],
  };
  const [dx, dy] = delta[key] ?? [0, 0];
  if (!dx && !dy) return null;
  return fitRegion(
    shift
      ? { ...r, width: r.width + dx, height: r.height + dy }
      : { ...r, x: r.x + dx, y: r.y + dy },
  );
}
