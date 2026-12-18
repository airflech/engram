import { useId } from "react";
import s from "./Choice.module.css";

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
}

export interface ChoiceProps<T extends string> {
  /** Visible question the options answer, e.g. "Насколько уверены?". */
  label: string;
  options: readonly ChoiceOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
}

/**
 * One choice out of a few, drawn as chips. Built on native radio inputs, so
 * arrow keys, Tab and screen readers work without extra code.
 */
export function Choice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset className={s.group}>
      <legend className={s.legend}>{label}</legend>
      {options.map((o) => (
        <label key={o.value} className={s.chip}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}
