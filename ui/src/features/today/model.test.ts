import { describe, expect, it } from "vitest";
import { daysWord, exercisesWord, formatDay, headline, minutesWord, overdueText } from "./model";

describe("Russian plurals", () => {
  it.each([
    [1, "упражнение"],
    [2, "упражнения"],
    [5, "упражнений"],
    [11, "упражнений"],
    [12, "упражнений"],
    [21, "упражнение"],
    [22, "упражнения"],
    [42, "упражнения"],
    [111, "упражнений"],
  ])("%i %s", (n, word) => {
    expect(exercisesWord(n)).toBe(word);
  });

  it("covers minutes and days", () => {
    expect(minutesWord(1)).toBe("минута");
    expect(minutesWord(3)).toBe("минуты");
    expect(minutesWord(18)).toBe("минут");
    expect(daysWord(1)).toBe("день");
    expect(daysWord(4)).toBe("дня");
    expect(daysWord(9)).toBe("дней");
  });
});

describe("headline", () => {
  it("states the work and the time", () => {
    expect(headline(3, 3)).toBe("На сегодня 3 упражнения, около 3 минут");
    expect(headline(42, 18)).toBe("На сегодня 42 упражнения, около 18 минут");
    expect(headline(1, 1)).toBe("На сегодня 1 упражнение, около 1 минуты");
  });

  it("says when nothing is due", () => {
    expect(headline(0, 0)).toBe("На сегодня всё повторено");
  });
});

describe("overdueText", () => {
  it("distinguishes today from overdue", () => {
    expect(overdueText(0)).toBe("на сегодня");
    expect(overdueText(1)).toBe("просрочено на 1 день");
    expect(overdueText(5)).toBe("просрочено на 5 дней");
  });
});

describe("formatDay", () => {
  it("formats a capitalized Russian date", () => {
    expect(formatDay(new Date(2026, 11, 18))).toBe("Пятница, 18 декабря");
  });
});
