import s from "./Progress.module.css";
import { t } from "../../i18n";

export interface ProgressProps {
  value: number;
  max: number;
  /** What is progressing, for screen readers, e.g. "Сессия". */
  label: string;
  /** What to read out instead of "16 из 42". */
  text?: string;
}

export function Progress({ value, max, label, text }: ProgressProps) {
  const clamped = Math.min(max, Math.max(0, value));
  const ratio = max > 0 ? clamped / max : 0;
  return (
    <div
      className={s.track}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-valuetext={text ?? t().progress.of(clamped, max)}
    >
      <div className={s.bar} style={{ transform: `scaleX(${ratio})` }} />
    </div>
  );
}
