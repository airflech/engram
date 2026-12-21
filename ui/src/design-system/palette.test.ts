import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blend, contrast } from "./color";
import { palettes, type Palette } from "./palette";
import { retentionLabel, retentionPercent } from "./retention";

const AA_TEXT = 4.5;
const AA_GRAPHIC = 3;

describe.each(Object.entries(palettes))("%s palette", (_name, p: Palette) => {
  it.each([
    ["text on paper", p.text, p.paper],
    ["muted on paper", p.muted, p.paper],
    ["text on sheet", p.text, p.sheet],
    ["muted on sheet", p.muted, p.sheet],
    ["ink on paper", p.ink, p.paper],
    ["paper on text (main button)", p.paper, p.text],
    ["on-ink on ink", p.onInk, p.ink],
    ["on-ink on error (delete button)", p.onInk, p.error],
    ["error on sheet (dialogs, menus)", p.error, p.sheet],
    ["error on paper", p.error, p.paper],
    ["faded ink on paper", p.inkFaded, p.paper],
    ["faded ink on wash", p.inkFaded, p.inkWash],
    ["ink on wash", p.ink, p.inkWash],
  ])("%s meets WCAG AA for text", (_label, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(Object.entries(p).filter(([k]) => k.startsWith("topic")))(
    "%s lines stand out from the paper",
    (_key, hex) => {
      expect(contrast(hex, p.paper)).toBeGreaterThanOrEqual(AA_GRAPHIC);
    },
  );

  // Mirrors `.screen[data-ink]` in Session.module.css: the tokens a coloured page turns.
  describe.each(Object.entries(p).filter(([k]) => k.startsWith("stage")))("on %s", (key, stage) => {
    const sun = key === "stageAmber";
    const [on, dark, light] = [sun ? "#14162B" : "#FFFFFF", "#14162B", "#FFFFFF"];
    const over = (top: string, alpha: number, below = stage) => blend(top, below, alpha);
    const surfaces = {
      page: stage,
      sheet: sun ? over(light, 0.28) : over(dark, 0.22),
      wash: sun ? over(light, 0.55) : over(dark, 0.42),
    };
    it.each(Object.entries(surfaces))("text and quiet text read on the %s", (_name, bg) => {
      expect(contrast(on, bg)).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrast(over(on, 0.9, bg), bg)).toBeGreaterThanOrEqual(AA_TEXT);
    });
  });

  it("ink stands out from the trace stroke", () => {
    expect(contrast(p.ink, p.paper)).toBeGreaterThanOrEqual(AA_GRAPHIC);
  });
});

describe("tokens.css", () => {
  const css = readFileSync(join(__dirname, "tokens.css"), "utf8");
  const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

  it.each(Object.entries(palettes))("mirrors the %s palette", (name, p) => {
    const block = css.split(`/* theme:${name} */`)[1]?.split("}")[0] ?? "";
    for (const [key, hex] of Object.entries(p)) {
      expect(block, `--color-${kebab(key)} in ${name}`).toMatch(
        new RegExp(`--color-${kebab(key)}:\\s*${hex};`, "i"),
      );
    }
  });
});

describe("retention", () => {
  it.each([
    [0.95, "держится крепко"],
    [0.7, "начинает забываться"],
    [0.4, "забывается"],
    [0.1, "почти забыто"],
  ])("labels %s as %s", (r, label) => {
    expect(retentionLabel(r)).toBe(label);
  });

  it("formats percent and clamps", () => {
    expect(retentionPercent(0.724)).toBe("72%");
    expect(retentionPercent(1.4)).toBe("100%");
    expect(retentionPercent(-1)).toBe("0%");
  });
});
