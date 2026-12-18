/**
 * Color palette of the "Traces" direction: memory as ink that fades unless
 * it is traced again. This file is the source of truth; tokens.css mirrors
 * it and a test keeps the two in sync.
 */

export interface Palette {
  /** App background: cool paper. */
  paper: string;
  /** Raised surfaces: fields, chips. */
  sheet: string;
  /** Body text: graphite. */
  text: string;
  /** Secondary text: pencil. */
  muted: string;
  /** Fresh ink: primary actions and well-remembered material. */
  ink: string;
  /** Where text ink fades to as memory decays; still readable. */
  inkFaded: string;
  /** Decorative faded ink for broken trace strokes. */
  inkTrace: string;
  /** Tint behind selected items. */
  inkWash: string;
  /** Text on ink. */
  onInk: string;
  /** Hairlines between rows. */
  rule: string;
  /** Wrong answers and destructive actions. */
  error: string;
}

export const light: Palette = {
  paper: "#F3F5F4",
  sheet: "#FAFBFA",
  text: "#23272B",
  muted: "#5F676F",
  ink: "#2B45D4",
  inkFaded: "#5E6577",
  inkTrace: "#AEB9EE",
  inkWash: "#E6EAF9",
  onInk: "#FFFFFF",
  rule: "#DDE2E0",
  error: "#B83A4B",
};

export const dark: Palette = {
  paper: "#171B21",
  sheet: "#1F242B",
  text: "#E4E8EC",
  muted: "#9AA3AD",
  ink: "#8C9DFF",
  inkFaded: "#959BA6",
  inkTrace: "#3B4570",
  inkWash: "#252D45",
  onInk: "#10142B",
  rule: "#2C323A",
  error: "#F0828F",
};

export const palettes = { light, dark } as const;
export type ThemeName = keyof typeof palettes;
