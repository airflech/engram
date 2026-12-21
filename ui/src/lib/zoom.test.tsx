import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { NOW } from "../test/app";
import { createMemoryBackend } from "./memoryBackend";
import { autoZoom, savedZoom, stepZoom, type WindowSize, type Zoomer } from "./zoom";

function fakeZoomer(size: WindowSize) {
  let resized = () => {};
  const set = vi.fn(() => Promise.resolve());
  const zoomer: Zoomer = {
    size: () => Promise.resolve(size),
    onResize: (callback) => {
      resized = callback;
      return () => {};
    },
    set,
  };
  const resize = (to: WindowSize) =>
    act(async () => {
      size = to;
      resized();
      await Promise.resolve();
    });
  return { zoomer, set, resize };
}

const open = (zoomer: Zoomer | null) =>
  render(
    <App
      backend={createMemoryBackend({}, { now: NOW })}
      now={NOW}
      zoomer={zoomer}
      initialRoute={{ name: "settings" }}
    />,
  );

describe("zoom", () => {
  beforeEach(() => localStorage.removeItem("engram.zoom"));

  it("grows with the window, slower than the window, up to a limit", () => {
    expect(autoZoom({ width: 720, height: 520 })).toBe(1);
    expect(autoZoom({ width: 1200, height: 800 })).toBe(1);
    expect(autoZoom({ width: 1920, height: 1040 })).toBeCloseTo(1.25);
    expect(autoZoom({ width: 2560, height: 1400 })).toBeCloseTo(1.55);
    expect(autoZoom({ width: 3840, height: 2100 })).toBe(1.75);
    // A wide but low window is limited by its height.
    expect(autoZoom({ width: 3440, height: 800 })).toBe(1);
  });

  it("steps through the levels and stops at the ends", () => {
    expect(stepZoom(1.55, 1)).toBe(1.75);
    expect(stepZoom(1.55, -1)).toBe(1.5);
    expect(stepZoom(2, 1)).toBe(2);
    expect(stepZoom(0.9, -1)).toBe(0.9);
  });

  it("follows the window when it is maximized, and ignores a minimized one", async () => {
    const { zoomer, set, resize } = fakeZoomer({ width: 1200, height: 800 });
    open(zoomer);
    await screen.findByRole("radio", { name: "Авто" });
    expect(set).toHaveBeenLastCalledWith(1);
    await resize({ width: 2560, height: 1400 });
    await waitFor(() => expect(set).toHaveBeenLastCalledWith(1.55));
    await resize({ width: 0, height: 0 });
    expect(set).toHaveBeenLastCalledWith(1.55);
  });

  it("keeps a chosen scale, also between starts", async () => {
    const { zoomer, set, resize } = fakeZoomer({ width: 1200, height: 800 });
    const { unmount } = open(zoomer);
    await userEvent.click(await screen.findByRole("radio", { name: "150%" }));
    expect(set).toHaveBeenLastCalledWith(1.5);
    await resize({ width: 2560, height: 1400 });
    expect(set).toHaveBeenLastCalledWith(1.5);
    unmount();
    expect(savedZoom()).toBe(1.5);
    open(zoomer);
    expect(await screen.findByRole("radio", { name: "150%" })).toBeChecked();
  });

  it("answers to Ctrl with +, − and 0", async () => {
    const { zoomer, set } = fakeZoomer({ width: 1200, height: 800 });
    open(zoomer);
    const auto = await screen.findByRole("radio", { name: "Авто" });
    fireEvent.keyDown(window, { key: "=", ctrlKey: true });
    expect(set).toHaveBeenLastCalledWith(1.25);
    fireEvent.keyDown(window, { key: "-", metaKey: true });
    expect(set).toHaveBeenLastCalledWith(1);
    expect(auto).not.toBeChecked();
    fireEvent.keyDown(window, { key: "0", ctrlKey: true });
    expect(auto).toBeChecked();
  });

  it("leaves the browser's own zoom alone", async () => {
    open(null);
    await screen.findByRole("heading", { level: 1, name: "Настройки" });
    expect(screen.queryByRole("radio", { name: "Авто" })).not.toBeInTheDocument();
    expect(fireEvent.keyDown(window, { key: "=", ctrlKey: true })).toBe(true);
  });
});
