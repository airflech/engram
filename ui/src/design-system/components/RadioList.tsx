import { useId } from "react";
import s from "./RadioList.module.css";

export interface RadioListOption {
  value: string;
  label: string;
  /** Indent, for choosing a place in a tree. */
  depth?: number;
}

export interface RadioListProps {
  label: string;
  options: readonly RadioListOption[];
  value: string | null;
  onChange: (value: string) => void;
}

/** A vertical list of choices on native radios; scrolls when long. */
export function RadioList({ label, options, value, onChange }: RadioListProps) {
  const name = useId();
  return (
    <fieldset className={s.group}>
      <legend className={s.legend}>{label}</legend>
      <div className={s.scroll}>
        {options.map((o) => (
          <label
            key={o.value}
            className={s.option}
            style={{ paddingLeft: 10 + (o.depth ?? 0) * 16 }}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
