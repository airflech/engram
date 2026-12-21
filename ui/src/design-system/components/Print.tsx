import { memo, type PointerEvent } from "react";
import type { Ink } from "../ink";
import { crumble, draw, STROKE } from "../print";
import s from "./Print.module.css";

export interface PrintStroke {
  /** Recall now; null for what has never been reviewed: a thin line. */
  retention: number | null;
  /** Colour of its topic; without one the line takes the text colour. */
  ink?: Ink;
}

export interface PrintProps {
  strokes: readonly PrintStroke[];
  /** What the picture says, for screen readers; without it the print is decoration. */
  label?: string;
  /** Index of the stroke to bring forward; the rest step back. */
  now?: number;
  /** Index of the stroke that has just become whole again. */
  healed?: number;
  /** Draw it stroke by stroke when it appears. */
  grow?: boolean;
  className?: string | undefined;
  /** The stroke under the pointer, null when it leaves. */
  onPoint?: (index: number | null) => void;
  onPick?: (index: number) => void;
}

/**
 * The signature of the design: the learner's memory as a fingerprint. Every
 * exercise is a line that crumbles into dots as it is forgotten.
 */
export const Print = memo(function Print({
  strokes,
  label,
  now,
  healed,
  grow,
  className,
  onPoint,
  onPick,
}: PrintProps) {
  const drawing = draw(strokes.length);
  const indexAt = (e: { target: EventTarget }) => {
    const at = (e.target as Element).closest("[data-stroke]")?.getAttribute("data-stroke");
    return at == null ? null : Number(at);
  };
  return (
    <svg
      className={[s.print, className].filter(Boolean).join(" ")}
      viewBox={drawing.viewBox}
      data-focused={now === undefined ? undefined : ""}
      data-grow={grow ? "" : undefined}
      data-pick={onPick ? "" : undefined}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      {...(onPoint && {
        onPointerOver: (e: PointerEvent) => onPoint(indexAt(e)),
        onPointerLeave: () => onPoint(null),
      })}
      // A shortcut for the mouse; the same topics are buttons in the sidebar.
      {...(onPick && {
        onClick: (e) => {
          const i = indexAt(e);
          if (i !== null) onPick(i);
        },
      })}
    >
      {strokes.map((stroke, i) => {
        const line = drawing.strokes[i];
        if (!line) return null;
        const fresh = stroke.retention === null;
        return (
          <g
            key={i}
            className={s.stroke}
            data-stroke={i}
            data-now={i === now ? "" : undefined}
            data-healed={i === healed ? "" : undefined}
            style={{
              ...(stroke.ink && { stroke: `var(--color-topic-${stroke.ink})` }),
              ...(grow && { animationDelay: `${Math.round((i / strokes.length) * 500)}ms` }),
            }}
          >
            <path
              d={line.d}
              strokeWidth={fresh ? STROKE * 0.26 : STROKE}
              strokeDasharray={
                stroke.retention === null ? undefined : crumble(stroke.retention, line.length)
              }
            />
            {i === healed && (
              <path
                className={s.heal}
                d={line.d}
                strokeWidth={STROKE}
                strokeDasharray={line.length + 1}
                style={{ strokeDashoffset: 0, "--length": line.length + 1 } as React.CSSProperties}
              />
            )}
            {(onPoint || onPick) && <path className={s.hit} d={line.d} />}
          </g>
        );
      })}
    </svg>
  );
});
