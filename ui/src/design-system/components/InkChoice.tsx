import { useId } from "react";
import { INKS, inkStyle, type Ink } from "../ink";
import { t } from "../../i18n";
import s from "./InkChoice.module.css";

/** Pick the colour of a topic. */
export function InkChoice({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Ink;
  onChange: (ink: Ink) => void;
}) {
  const name = useId();
  return (
    <fieldset className={s.group}>
      <legend className={s.legend}>{label}</legend>
      {INKS.map((ink) => (
        <label key={ink} className={s.swatch} style={inkStyle(ink)} title={t().inks[ink]}>
          <input
            type="radio"
            name={name}
            value={ink}
            aria-label={t().inks[ink]}
            checked={value === ink}
            onChange={() => onChange(ink)}
          />
        </label>
      ))}
    </fieldset>
  );
}
