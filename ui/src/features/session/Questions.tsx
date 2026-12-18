import { Fragment } from "react";
import { Matter } from "../../design-system/components";
import type { ChoiceOption } from "../../lib/bindings";
import { parseCloze } from "../../lib/cloze";
import { gradeText } from "../../lib/grade";
import s from "./Session.module.css";

/** Cloze text with a field in each gap; after checking, each gap shows the right answer. */
export function ClozeQuestion({
  text,
  values,
  onChange,
  checked,
}: {
  text: string;
  values: string[];
  onChange: (values: string[]) => void;
  checked: boolean;
}) {
  const segments = parseCloze(text);
  const gapIndex = segments.map(
    (_, i) => segments.slice(0, i).filter((x) => x.type === "gap").length,
  );
  return (
    <div className={s.question}>
      {segments.map((seg, i) => {
        if (seg.type === "text") return <Matter key={i} inline text={seg.text} />;
        const n = gapIndex[i] ?? 0;
        const value = values[n] ?? "";
        if (checked) {
          const ok = gradeText(value, [seg.answer]) !== "incorrect";
          return (
            <span key={i} className={s.filled} data-ok={ok ? "" : undefined}>
              {!ok && value.trim() && <s className={s.given}>{value}</s>}
              <Matter inline text={ok && value.trim() ? value : seg.answer} />
            </span>
          );
        }
        return (
          <Fragment key={i}>
            <input
              className={s.gap}
              aria-label={`Пропуск ${n + 1}${seg.hint ? `, подсказка: ${seg.hint}` : ""}`}
              placeholder={seg.hint ?? ""}
              autoComplete="off"
              spellCheck={false}
              autoFocus={n === 0}
              value={value}
              size={Math.max(6, value.length + 1)}
              onChange={(e) => onChange(values.map((v, j) => (j === n ? e.target.value : v)))}
            />
          </Fragment>
        );
      })}
    </div>
  );
}

/** Options as a list to pick from; after checking, right and wrong picks are marked. */
export function OptionsQuestion({
  options,
  order,
  multiple,
  picked,
  onChange,
  checked,
}: {
  options: readonly ChoiceOption[];
  /** Display order, as indices into `options`. */
  order: readonly number[];
  multiple: boolean;
  picked: readonly number[];
  onChange: (picked: number[]) => void;
  checked: boolean;
}) {
  return (
    <fieldset className={s.options}>
      <legend className={s.visuallyHidden}>Варианты ответа</legend>
      {order.map((i, n) => {
        const o = options[i];
        if (!o) return null;
        const on = picked.includes(i);
        const state = !checked
          ? undefined
          : o.correct
            ? on
              ? "right"
              : "missed"
            : on
              ? "wrong"
              : undefined;
        return (
          <label key={i} className={s.option} data-state={state}>
            <input
              type={multiple ? "checkbox" : "radio"}
              name="options"
              checked={on}
              disabled={checked}
              autoFocus={n === 0}
              onChange={() =>
                onChange(multiple ? (on ? picked.filter((x) => x !== i) : [...picked, i]) : [i])
              }
            />
            <span className={s.optionKey} aria-hidden>
              {n + 1}
            </span>
            <Matter inline text={o.text} />
            {state && <span className={s.mark}>{MARK[state]}</span>}
          </label>
        );
      })}
    </fieldset>
  );
}

const MARK = { right: "верно", wrong: "неверно", missed: "тоже верно" } as const;
