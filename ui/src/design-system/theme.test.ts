import { afterEach, describe, expect, it, vi } from "vitest";
import { applyTheme, resolveTheme } from "./theme";

function mockMedia(matches: boolean) {
  const listeners = new Set<() => void>();
  const media = {
    matches,
    addEventListener: vi.fn((_: string, fn: () => void) => listeners.add(fn)),
    removeEventListener: vi.fn((_: string, fn: () => void) => listeners.delete(fn)),
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
  return {
    media,
    flip(next: boolean) {
      media.matches = next;
      listeners.forEach((fn) => fn());
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("resolveTheme", () => {
  it("follows the OS for system", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("keeps explicit choices", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

describe("applyTheme", () => {
  it("sets data-theme and follows OS changes for system", () => {
    const { flip, media } = mockMedia(false);
    const root = document.createElement("html");
    const stop = applyTheme("system", root);
    expect(root.dataset.theme).toBe("light");
    flip(true);
    expect(root.dataset.theme).toBe("dark");
    stop();
    expect(media.removeEventListener).toHaveBeenCalled();
  });

  it("does not subscribe for an explicit theme", () => {
    const { media } = mockMedia(true);
    const root = document.createElement("html");
    applyTheme("light", root)();
    expect(root.dataset.theme).toBe("light");
    expect(media.addEventListener).not.toHaveBeenCalled();
  });
});
