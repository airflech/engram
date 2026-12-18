import axe from "axe-core";
import { expect } from "vitest";

/**
 * Fail the test on accessibility violations. Contrast is checked against the
 * palette in palette.test.ts, since jsdom does not render colors.
 */
export async function expectAccessible(container: Element) {
  const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}
