import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { demoLibrary } from "../../fixtures/demo";
import { sampleLibrary } from "../../fixtures/library";
import type { TodaySummary } from "../../lib/bindings";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { NOW, renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";
import { growthOf } from "../stats/growth";
import { strokesOf } from "./print";

const demo = () => createMemoryBackend(demoLibrary("ru", NOW()), { now: NOW });
const strokes = (root: ParentNode) => [...root.querySelectorAll("[data-stroke]")];

describe("The library's print", () => {
  it("goes topic by topic in the topic's colour", async () => {
    const summary = await demo().todaySummary();
    const all = strokesOf(summary);
    expect(all).toHaveLength(summary.print.length);
    const order = all.map((x) => x.deckId).filter((d, i, a) => d !== a[i - 1]);
    expect(new Set(order).size).toBe(order.length);
    const krebs = summary.spaces.flatMap((s) => s.decks).find((d) => d.name === "Цикл Кребса");
    expect(all.filter((x) => x.topic === "Цикл Кребса").every((x) => x.ink === krebs?.ink)).toBe(
      true,
    );
    const only = strokesOf(summary, {
      decks: new Set([21]),
      recalled: new Map([[all.at(-1)?.ids[0] ?? 0, 1]]),
    });
    expect(only.every((x) => x.deckId === 21)).toBe(true);
    expect(only.at(-1)?.retention).toBe(1);
  });

  it("shows its growth month by month, skipping months that added nothing", async () => {
    const summary = await demo().todaySummary();
    const steps = growthOf(summary, NOW());
    expect(steps.length).toBeGreaterThan(1);
    expect(steps.at(-1)).toMatchObject({ label: "Сейчас", count: summary.print.length, size: 1 });
    const counts = steps.map((x) => x.count);
    expect(counts).toEqual([...new Set(counts)].sort((a, b) => a - b));
    const once: TodaySummary = {
      ...summary,
      print: summary.print.map((m) => ({ ...m, createdAt: NOW().toISOString() })),
    };
    expect(growthOf(once, NOW())).toHaveLength(1);
  });
});

describe("The print on screen", () => {
  it("names the line under the pointer and opens its topic", async () => {
    const { user, container } = renderApp({ backend: demo() });
    const print = await screen.findByRole("img", { name: /^Отпечаток памяти: \d+ упражн/ });
    await expectAccessible(container);
    const last = strokes(print).at(-1) as Element;
    fireEvent.pointerOver(last.querySelector("path") as Element);
    expect(await screen.findByText(/Цикл Кребса, ещё не повторяли/)).toBeInTheDocument();
    fireEvent.pointerLeave(print);
    expect(await screen.findByText(/каждая линия — упражнение/)).toBeInTheDocument();
    await user.click(last.querySelector("path") as Element);
    expect(await screen.findByRole("heading", { name: "Цикл Кребса" })).toBeInTheDocument();
  });

  it("changes the colour of a topic", async () => {
    const backend = demo();
    const setDeckInk = vi.spyOn(backend, "setDeckInk");
    const { user, container } = renderApp({ backend, route: { name: "deck", deckId: 21 } });
    const colours = await screen.findByRole("group", { name: "Цвет темы" });
    await user.click(within(colours).getByRole("radio", { name: "Фиолетовый" }));
    expect(setDeckInk).toHaveBeenCalledWith(21, "violet");
    await waitFor(() =>
      expect(within(colours).getByRole("radio", { name: "Фиолетовый" })).toBeChecked(),
    );
    await expectAccessible(container);
    setDeckInk.mockRejectedValueOnce(new Error("disk"));
    await user.click(within(colours).getByRole("radio", { name: "Красный" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось сменить цвет");
  });

  it("turns the session to the topic's colour and heals the line that was recalled", async () => {
    const { user, container } = renderApp({ backend: demo(), route: { name: "session" } });
    await user.click(await screen.findByRole("button", { name: /Показать ответ/ }));
    expect(container.querySelector("[data-ink]")).toHaveAttribute("data-ink");
    const asked = container.querySelector("[data-now]");
    const at = asked?.getAttribute("data-stroke");
    expect(asked?.querySelector("path")).toHaveAttribute("stroke-dasharray");
    await user.click(screen.getByRole("button", { name: /^Вспомнил/ }));
    await waitFor(() =>
      expect(container.querySelector("[data-healed]")).toHaveAttribute("data-stroke", at),
    );
    expect(container.querySelector("[data-healed] path")).not.toHaveAttribute("stroke-dasharray");
    await expectAccessible(container);
  });

  it("draws new exercises as thin lines", async () => {
    renderApp({ backend: createMemoryBackend(sampleLibrary, { now: NOW }) });
    const print = await screen.findByRole("img", { name: "Отпечаток памяти: 7 упражнений" });
    for (const x of strokes(print))
      expect(Number(x.querySelector("path")?.getAttribute("stroke-width"))).toBeLessThan(3);
  });
});
