/**
 * Color palette of the "Print" direction: memory is a fingerprint whose lines
 * crumble into dots as they are forgotten. This file is the source of truth;
 * tokens.css mirrors it and a test keeps the two in sync.
 */

export interface Palette {
  /** App background. */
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
  /** Strokes of a topic in the memory print. */
  topicBlue: string;
  topicRed: string;
  topicGreen: string;
  topicViolet: string;
  topicAmber: string;
  /** The whole window while an exercise of the topic is asked. */
  stageBlue: string;
  stageRed: string;
  stageGreen: string;
  stageViolet: string;
  stageAmber: string;
}

export const light: Palette = {
  paper: "#FFFFFF",
  sheet: "#F6F7FC",
  text: "#14162B",
  muted: "#5A6078",
  ink: "#2B45D4",
  inkFaded: "#5E6577",
  inkTrace: "#AEB9EE",
  inkWash: "#E9EDFB",
  onInk: "#FFFFFF",
  rule: "#DFE3F0",
  error: "#C2203F",
  topicBlue: "#2B45D4",
  topicRed: "#EE4526",
  topicGreen: "#00875F",
  topicViolet: "#A42BC6",
  topicAmber: "#D67C00",
  stageBlue: "#2B45D4",
  stageRed: "#C2331A",
  stageGreen: "#007A56",
  stageViolet: "#8D22AB",
  stageAmber: "#FFC233",
};

export const dark: Palette = {
  paper: "#0F1122",
  sheet: "#1A1D35",
  text: "#F2F3FB",
  muted: "#A4AAC4",
  ink: "#8C9DFF",
  inkFaded: "#959BB0",
  inkTrace: "#3B4570",
  inkWash: "#232850",
  onInk: "#10142B",
  rule: "#2B3050",
  error: "#F0828F",
  topicBlue: "#7F93FF",
  topicRed: "#FF7A5C",
  topicGreen: "#3FD6A3",
  topicViolet: "#E07CF7",
  topicAmber: "#FFBF47",
  stageBlue: "#2338AD",
  stageRed: "#93260F",
  stageGreen: "#075A43",
  stageViolet: "#641A7A",
  stageAmber: "#E2A21D",
};

export const palettes = { light, dark } as const;
export type ThemeName = keyof typeof palettes;
