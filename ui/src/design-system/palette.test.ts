import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast } from "./color";
import { palettes, type Palette } from "./palette";
import { retentionInk, retentionLabel, retentionPercent } from "./retention";

const AA_TEXT = 4.5;
const AA_GRAPHIC = 3;

describe.each(Object.entries(palettes))("%s palette", (_name, p: Palette) => {
  it.each([
    ["text on paper", p.text, p.paper],
    ["muted on paper", p.muted, p.paper],
    ["text on sheet", p.text, p.sheet],
    ["muted on sheet", p.muted, p.sheet],
    ["ink on paper", p.ink, p.paper],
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

  it("keeps every retention step readable", () => {
    for (let r = 0; r <= 1.0001; r += 0.05) {
      expect(contrast(retentionInk(r, p), p.paper)).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrast(retentionInk(r, p), p.inkWash)).toBeGreaterThanOrEqual(AA_TEXT);
    }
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
  it("is fresh ink at full retention and faded ink at none", () => {
    expect(retentionInk(1, palettes.light)).toBe(palettes.light.ink);
    expect(retentionInk(0, palettes.light)).toBe(palettes.light.inkFaded);
  });

  it.each([
    [0.95, "держится крепко"],
    [0.7, "начинает бледнеть"],
    [0.4, "бледнеет"],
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
