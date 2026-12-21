import { describe, expect, it } from "vitest";
import { isKey, withMod } from "./keys";

const press = (key: string, code: string) => new KeyboardEvent("keydown", { key, code });

describe("keys", () => {
  it("knows a letter key in a layout without Latin letters", () => {
    expect(isKey(press("k", "KeyK"), "k")).toBe(true);
    expect(isKey(press("K", "KeyK"), "k")).toBe(true);
    expect(isKey(press("л", "KeyK"), "k")).toBe(true);
    expect(isKey(press("Т", "KeyN"), "n")).toBe(true);
    expect(isKey(press("л", "KeyK"), "n")).toBe(false);
  });

  it("trusts the letter in other Latin layouts", () => {
    // Dvorak: the key in the place of K types T.
    expect(isKey(press("t", "KeyK"), "k")).toBe(false);
    expect(isKey(press("k", "KeyV"), "k")).toBe(true);
  });

  it("matches named keys as they are", () => {
    expect(isKey(press("Enter", "Enter"), "Enter")).toBe(true);
    expect(isKey(press("Enter", "NumpadEnter"), "Enter")).toBe(true);
    expect(isKey(press("Escape", "Escape"), "Enter")).toBe(false);
  });

  it("writes the modifier the way the system does", () => {
    expect(withMod("K", true)).toBe("⌘K");
    expect(withMod("Enter", true)).toBe("⌘↵");
    expect(withMod("Enter", false)).toBe("Ctrl Enter");
  });
});
