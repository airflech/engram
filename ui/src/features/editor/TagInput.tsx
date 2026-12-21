import { useId, useState } from "react";
import s from "./Editor.module.css";
import { t } from "../../i18n";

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
  const add = (...raw: string[]) => {
    const next = [...tags];
    for (const x of raw) {
      const tag = x.trim().replace(/^#+/, "").trim();
      if (tag && !next.some((t) => same(t, tag))) next.push(tag);
    }
    if (next.length > tags.length) onChange(next);
    setDraft("");
  };
  return (
    <div className={s.tagField}>
      <label htmlFor={id} className={s.groupLabel}>
        {t().editor.tags}
      </label>
      <div className={s.tagBox}>
        {tags.map((tag) => (
          <span key={tag} className={s.chip}>
            #{tag}
            <button
              type="button"
              className={s.chipRemove}
              aria-label={t().editor.removeTag(tag)}
              onClick={() => onChange(tags.filter((x) => x !== tag))}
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
          placeholder={tags.length ? "" : t().editor.tagsPlaceholder}
          onChange={(e) => {
            const value = e.target.value;
            if (value.includes(",")) add(...value.split(",").slice(0, -1));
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
      <p className={s.help}>{t().editor.tagsHelp}</p>
    </div>
  );
}
