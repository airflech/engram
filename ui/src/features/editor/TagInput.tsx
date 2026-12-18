import { useId, useState } from "react";
import s from "./Editor.module.css";

export interface TagInputProps {
  tags: string[];
  onChange: (tags: string[]) => void;
  /** Tags already used elsewhere, offered as suggestions. */
  suggestions?: string[];
}

const same = (a: string, b: string) => a.toLocaleLowerCase("ru") === b.toLocaleLowerCase("ru");

/** Tags as chips. Enter or a comma adds one; Backspace in an empty field removes the last. */
export function TagInput({ tags, onChange, suggestions = [] }: TagInputProps) {
  const [draft, setDraft] = useState("");
  const id = useId();
  const add = (raw: string) => {
    const tag = raw.trim().replace(/^#+/, "").trim();
    if (tag && !tags.some((t) => same(t, tag))) onChange([...tags, tag]);
    setDraft("");
  };
  return (
    <div className={s.tagField}>
      <label htmlFor={id} className={s.groupLabel}>
        Теги
      </label>
      <div className={s.tagBox}>
        {tags.map((t) => (
          <span key={t} className={s.chip}>
            #{t}
            <button
              type="button"
              className={s.chipRemove}
              aria-label={`Убрать тег ${t}`}
              onClick={() => onChange(tags.filter((x) => x !== t))}
            >
              ×
            </button>
          </span>
        ))}
        <input
          id={id}
          className={s.tagInput}
          value={draft}
          list={`${id}-list`}
          placeholder={tags.length ? "" : "экзамен, формулы…"}
          onChange={(e) => {
            const value = e.target.value;
            if (value.includes(",")) value.split(",").slice(0, -1).forEach(add);
            setDraft(value.includes(",") ? (value.split(",").pop() ?? "") : value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft.trim()) {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && tags.length) {
              onChange(tags.slice(0, -1));
            }
          }}
          onBlur={() => draft.trim() && add(draft)}
        />
        <datalist id={`${id}-list`}>
          {suggestions
            .filter((x) => !tags.some((t) => same(t, x)))
            .map((x) => (
              <option key={x} value={x} />
            ))}
        </datalist>
      </div>
      <p className={s.help}>По тегам можно собрать повторение перед экзаменом из разных тем.</p>
    </div>
  );
}
