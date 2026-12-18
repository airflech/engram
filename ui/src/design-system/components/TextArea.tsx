import { useId, useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";
import s from "./TextField.module.css";

export interface TextAreaProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "id" | "value"
> {
  label: string;
  value: string;
  hint?: string | undefined;
  error?: string | undefined;
  /** Set in the material typeface. */
  matter?: boolean;
}

/** A multi-line field that grows with its text. */
export function TextArea({
  label,
  hint,
  error,
  matter = false,
  className,
  value,
  rows = 2,
  ...rest
}: TextAreaProps) {
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <div className={[s.root, className].filter(Boolean).join(" ")}>
      <label htmlFor={id} className={s.label}>
        {label}
      </label>
      <div className={s.box} data-invalid={error ? "" : undefined}>
        <textarea
          ref={ref}
          id={id}
          rows={rows}
          value={value}
          className={[s.input, s.area, matter && s.matter].filter(Boolean).join(" ")}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          data-matter={matter ? "" : undefined}
          {...rest}
        />
      </div>
      {hint && (
        <p id={hintId} className={s.help}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className={s.error}>
          {error}
        </p>
      )}
    </div>
  );
}
