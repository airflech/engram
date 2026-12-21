import type { Ink } from "../ink";
import { crumble, mini, MINI_WIDTH } from "../print";
import s from "./Print.module.css";

/** A topic's own small print: whole while it is remembered, dots as it is forgotten. */
export function MiniPrint({
  ink,
  retention,
  className,
}: {
  ink: Ink;
  retention: number | null;
  className?: string | undefined;
}) {
  return (
    <svg
      className={[s.print, className].filter(Boolean).join(" ")}
      viewBox="-17 -20 34 40"
      aria-hidden="true"
      style={{ stroke: `var(--color-topic-${ink})` }}
    >
      <path
        d={mini.d}
        strokeWidth={retention === null ? 1.8 : MINI_WIDTH}
        strokeDasharray={
          retention === null ? undefined : crumble(retention, mini.length, MINI_WIDTH)
        }
      />
    </svg>
  );
}
