import { describe, expect, it } from "vitest";
import { inWords, short } from "./interval";

describe("interval", () => {
  it("says a span the way a person would", () => {
    expect(inWords(0)).toBe("1 минута");
    expect(inWords(600)).toBe("10 минут");
    expect(inWords(3 * 3600)).toBe("3 часа");
    expect(inWords(86_400)).toBe("1 день");
    expect(inWords(4 * 86_400)).toBe("4 дня");
    expect(inWords(21 * 86_400)).toBe("21 день");
    expect(inWords(65 * 86_400)).toBe("2 месяца");
    expect(inWords(365 * 86_400)).toBe("1 год");
    expect(inWords(548 * 86_400)).toBe("1,5 года");
    expect(inWords(5 * 365 * 86_400)).toBe("5 лет");
  });

  it("has a short form for buttons", () => {
    expect([30, 360, 7200, 4 * 86_400, 90 * 86_400, 548 * 86_400].map(short)).toEqual([
      "1 мин",
      "6 мин",
      "2 ч",
      "4 дн",
      "3 мес",
      "1,5 г",
    ]);
  });
});
