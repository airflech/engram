import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Stats } from "../../lib/bindings";
import { duration, forecastDay, forecastText, headline, recallText, weeks } from "./model";

const today = new Date(2026, 11, 18); // a Friday

describe("weeks", () => {
  it("lays days out Monday first, padding the edges", () => {
    const grid = weeks([1, 0, 4, 2], today);
    // Tue 15th to Fri 18th: one week, Monday empty, Saturday and Sunday empty.
    expect(grid).toHaveLength(1);
    const [week] = grid;
    expect(week?.map((c) => c?.count ?? null)).toEqual([null, 1, 0, 4, 2, null, null]);
    expect(week?.[1]?.date.getDate()).toBe(15);
  });

  it("scales ink to the busiest day", () => {
    const levels = weeks([0, 1, 2, 3, 8], today)
      .flat()
      .flatMap((c) => (c ? [c.level] : []));
    expect(levels).toEqual([0, 1, 1, 2, 4]);
  });
});

// Berlin: summer time began on 28 March 2027 and ends on 31 October 2027.
describe("over a clock change", () => {
  beforeAll(() => void vi.stubEnv("TZ", "Europe/Berlin"));
  afterAll(() => void vi.unstubAllEnvs());

  it("gives every day its own cell", () => {
    const cells = weeks([1, 1, 1, 1, 1], new Date(2027, 2, 30, 12)).flat();
    expect(cells.map((c) => c?.date.getDate() ?? null)).toEqual([
      ...[null, null, null, null, 26, 27, 28],
      ...[29, 30, null, null, null, null, null],
    ]);
  });

  it("names the forecast days late in the evening", () => {
    const evening = new Date(2027, 2, 26, 23, 30);
    expect(forecastDay(2, evening)).toMatch(/28/);
    expect(forecastDay(3, evening)).toMatch(/29/);
  });
});

describe("texts", () => {
  it("writes durations", () => {
    expect(duration(40)).toBe("40 минут");
    expect(duration(60)).toBe("1 час");
    expect(duration(372)).toBe("6 часов 12 минут");
  });

  it("writes the headline and recall", () => {
    const st = { reviews: 0, minutes: 0 } as Stats;
    expect(headline(st)).toBe("Здесь появится история ваших повторений");
    expect(headline({ ...st, reviews: 412, minutes: 372 })).toBe(
      "За полгода 412 ответов, 6 часов 12 минут занятий",
    );
    expect(recallText(0.874)).toContain("87%");
    expect(recallText(null)).toContain("появится");
  });

  it("names forecast days and sums the week", () => {
    expect(forecastDay(0, today)).toBe("Сегодня");
    expect(forecastDay(1, today)).toBe("Завтра");
    expect(forecastDay(3, today)).toMatch(/21/);
    expect(forecastText([0, 0, 0, 0, 0, 0, 0, 9])).toBe("На этой неделе повторять нечего.");
    expect(forecastText([3, 1, 0, 0, 0, 0, 1, 9])).toBe("За неделю вернётся 5 упражнений.");
  });
});
