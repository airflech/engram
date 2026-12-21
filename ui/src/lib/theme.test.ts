import { afterEach, describe, expect, it } from "vitest";
import { chooseTheme, savedTheme, showTheme } from "./theme";

describe("theme choice", () => {
  afterEach(() => localStorage.removeItem("engram.theme"));

  it("follows the system until a theme is chosen, and keeps the choice", () => {
    expect(savedTheme()).toBe("system");
    chooseTheme("dark");
    expect(savedTheme()).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    chooseTheme("system");
    expect(savedTheme()).toBe("system");
  });

  it("ignores a broken saved value", () => {
    localStorage.setItem("engram.theme", "sepia");
    expect(savedTheme()).toBe("system");
    showTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
