import type { CSSProperties } from "react";
import type { Ink } from "../lib/bindings";

export type { Ink };

/** Topic colours in the order the core hands them out. */
export const INKS: readonly Ink[] = ["blue", "red", "green", "violet", "amber"];

/** Makes `--topic` the colour of a topic for an element and what is inside. */
export const inkStyle = (ink: Ink) => ({ "--topic": `var(--color-topic-${ink})` }) as CSSProperties;
