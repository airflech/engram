import { useId, type InputHTMLAttributes } from "react";
import s from "./TextField.module.css";

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  label: string;
  /** Short help shown at the right edge, e.g. "Enter — проверить". */
  hint?: string | undefined;
  /** Error under the field; also marks it invalid for assistive tech. */
  error?: string | undefined;
  /** Set in the material typeface: for answers, not app settings. */
  matter?: boolean;
}

export function TextField({
  label,
  hint,
  error,
  matter = false,
  className,
  ...rest
}: TextFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={[s.root, className].filter(Boolean).join(" ")}>
      <label htmlFor={id} className={s.label}>
        {label}
      </label>
      <div className={s.box} data-invalid={error ? "" : undefined}>
        <input
          id={id}
          className={matter ? `${s.input} ${s.matter}` : s.input}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          data-matter={matter ? "" : undefined}
          {...rest}
        />
        {hint && (
          <span id={hintId} className={s.hint}>
            {hint}
          </span>
        )}
      </div>
      {error && (
        <p id={errorId} className={s.error}>
          {error}
        </p>
      )}
    </div>
  );
}
