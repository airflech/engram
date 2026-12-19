import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import type { Route } from "../app/navigation";
import { createMemoryBackend, type MemorySeed } from "../lib/memoryBackend";
import { NOW } from "../test/app";
import { en } from "./en";
import { preferredLocale, saveLocale } from ".";
import { ru } from "./ru";

const english: MemorySeed = {
  spaces: [{ id: 1, name: "Biology" }],
  decks: [
    { id: 10, spaceId: 1, parentId: null, name: "Cells", position: 0 },
    { id: 11, spaceId: 1, parentId: 10, name: "Organelles", position: 0 },
  ],
  exercises: [
    {
      id: 100,
      deckId: 11,
      exercise: { kind: "true_false", statement: "Bacteria have a nucleus", answer: false },
      tags: ["exam"],
    },
    {
      id: 101,
      deckId: 11,
      exercise: { kind: "flashcard", front: "Mitochondrion", back: "Makes ATP", reversible: false },
      tags: [],
    },
  ],
  log: [
    { exerciseId: 100, at: new Date(NOW().getTime() - 86_400_000).toISOString(), rating: "again" },
  ],
};

/** Text and accessible names on screen, where a missed Russian string would show. */
const visibleText = () =>
  [
    document.body.textContent ?? "",
    ...[...document.querySelectorAll("[aria-label],[placeholder],[title],[alt]")].flatMap((el) =>
      ["aria-label", "placeholder", "title", "alt"].map((a) => el.getAttribute(a) ?? ""),
    ),
  ].join(" ");

const keysOf = (o: object, prefix = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? keysOf(v, `${prefix}${k}.`)
      : [`${prefix}${k}`],
  );

describe("i18n", () => {
  it("has the same messages in every language", () => {
    expect(keysOf(en).sort()).toEqual(keysOf(ru).sort());
  });

  it("counts in English", () => {
    expect(en.count.exercises(1)).toBe("1 exercise");
    expect(en.count.exercises(21)).toBe("21 exercises");
    expect(en.session.shouldBe(1)).toBe("should be 1st");
    expect(en.session.shouldBe(12)).toBe("should be 12th");
    expect(en.session.shouldBe(23)).toBe("should be 23rd");
    expect(en.today.headline(3, 2)).toBe("3 exercises for today, about 2 minutes");
  });

  it("prefers the saved choice, then the system language", () => {
    saveLocale("en");
    expect(preferredLocale()).toBe("en");
    localStorage.removeItem("engram.locale");
    expect(preferredLocale()).toBe(/^(ru|uk|be|kk)/i.test(navigator.language) ? "ru" : "en");
  });

  const routes: [string, Route][] = [
    ["today", { name: "today" }],
    ["a topic", { name: "deck", deckId: 11 }],
    ["the editor", { name: "new-exercise", deckId: 11 }],
    ["import", { name: "import" }],
    ["statistics", { name: "stats" }],
    ["settings", { name: "settings" }],
  ];

  it.each(routes)("shows %s in English without Russian left", async (_, route) => {
    render(
      <App
        backend={createMemoryBackend(english, { now: NOW })}
        now={NOW}
        locale="en"
        initialRoute={route}
      />,
    );
    await screen.findByRole("heading", { level: 1 });
    // Let screens that load data settle.
    await new Promise((r) => setTimeout(r, 30));
    // The language list names Russian in Russian, on purpose.
    expect(visibleText().replaceAll("Русский", "")).not.toMatch(/[А-Яа-яЁё]/);
  });

  it("reviews in English", async () => {
    const user = userEvent.setup();
    render(<App backend={createMemoryBackend(english, { now: NOW })} now={NOW} locale="en" />);
    await user.click(await screen.findByRole("button", { name: /Start review/ }));
    expect(await screen.findByText("1 of 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Show answer/ })).toBeInTheDocument();
    expect(visibleText()).not.toMatch(/[А-Яа-яЁё]/);
  });

  it("switches the language from settings and keeps the page", async () => {
    const user = userEvent.setup();
    render(
      <App
        backend={createMemoryBackend(english, { now: NOW })}
        now={NOW}
        initialRoute={{ name: "settings" }}
      />,
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Настройки" })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "English" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem("engram.locale")).toBe("en");
    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();
  });
});
