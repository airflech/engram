import { t } from "../../i18n";

/** "1,2 МБ", "640 КБ" */
export function size(bytes: number): string {
  if (bytes < 1024 * 1024) return t().settings.kb(Math.max(1, Math.round(bytes / 1024)));
  return t().settings.mb(
    (bytes / 1024 / 1024).toLocaleString(t().tag, { maximumFractionDigits: 1 }),
  );
}
