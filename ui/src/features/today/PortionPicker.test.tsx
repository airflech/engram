import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { backlog } from "../../fixtures/backlog";
import { sampleToday } from "../../fixtures/today";
import type { Portion } from "../../lib/bindings";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { NOW, renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";
import { catchUpText } from "./model";
import { PortionPicker } from "./PortionPicker";

const today = NOW();
const behind = (minutes: number, days: (number | null)[]): Portion => ({
  ...sampleToday.portion,
  minutes,
  waiting: 102,
  behind: true,
  recall: 0.86,
  choices: [10, 20, 40, 60].map((m, i) => ({ minutes: m, days: days[i] ?? null })),
});

describe("catchUpText", () => {
  it("names the day the backlog is gone", () => {
    expect(catchUpText(behind(40, [null, 27, 7, 4]), today)).toBe(
      "По 40 минут в день — и вы всё наверстаете примерно к 25 декабря.",
    );
    expect(catchUpText(behind(60, [null, 9, 3, 1]), today)).toContain("примерно завтра");
  });

  it("says when the portion is too small and which one would do", () => {
    expect(catchUpText(behind(10, [null, null, 36, 11]), today)).toBe(
      "По 10 минут в день не наверстать и за два месяца. По 40 минут получится примерно к 23 января.",
    );
    expect(catchUpText(behind(20, []), today)).toContain("и по 60 минут в день не наверстать");
    expect(catchUpText(behind(0, []), today)).toContain("не больше 500");
  });
});

describe("PortionPicker", () => {
  it("reports a choice that could not be saved", async () => {
    render(
      <PortionPicker
        portion={sampleToday.portion}
        today={today}
        onChange={() => Promise.reject(new Error("x"))}
      />,
    );
    expect(screen.getByRole("radio", { name: "20 мин" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "40 мин" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось сохранить");
  });
});

describe("Today after a break", () => {
  it("offers a portion, follows the choice and gives one more after it", async () => {
    const backend = createMemoryBackend(backlog(today, 60), { now: NOW });
    const { user, container } = renderApp({ backend });
    expect(
      await screen.findByRole("heading", { level: 1, name: /На сегодня 48 упражнений/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Сверх порции накопилось 12 упражнений/)).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "10 мин" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: /На сегодня 24 упражнения/ }),
    ).toBeInTheDocument();
    await expectAccessible(container);

    for (const c of await backend.todayQueue())
      await backend.answer(c.exercise.id, { type: "self_rated", rating: "good" }, 1000);
    // Leaving and coming back reads the library again.
    await user.click(screen.getByRole("radio", { name: "20 мин" }));
    await user.click(await screen.findByRole("radio", { name: "10 мин" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Порция на сегодня готова" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Взять ещё 24 упражнения/ }));
    expect(await screen.findByText(/1 из 24/)).toBeInTheDocument();
  });

  it("stays out of the way when there is little to do", async () => {
    renderApp();
    await screen.findByRole("heading", { level: 1, name: /На сегодня 7 упражнений/ });
    expect(screen.queryByRole("radio", { name: "20 мин" })).not.toBeInTheDocument();
  });
});
