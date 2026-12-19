import type { ReactNode } from "react";
import { moved } from "./draft";
import s from "./Editor.module.css";
import { t } from "../../i18n";

export interface RowsProps<T> {
  items: readonly T[];
  onChange: (items: T[]) => void;
  /** Row content; `n` counts from 1, for labels. */
  render: (item: T, update: (item: T) => void, n: number) => ReactNode;
  /** A new empty row. */
  blank: () => T;
  addLabel: string;
  /** Noun for button labels, e.g. "вариант" → "Удалить вариант 2". */
  noun: string;
  /** Show up/down buttons. */
  reorder?: boolean;
  /** Error about the list as a whole, e.g. "нужно хотя бы 2 варианта". */
  error?: string | undefined;
}

/** An editable list: add, remove and (optionally) reorder rows. */
export function Rows<T>({
  items,
  onChange,
  render,
  blank,
  addLabel,
  noun,
  reorder = false,
  error,
}: RowsProps<T>) {
  const update = (i: number) => (item: T) => onChange(items.map((x, j) => (j === i ? item : x)));
  return (
    <div className={s.rows}>
      <ol className={s.rowList}>
        {items.map((item, i) => (
          <li key={i} className={s.rowItem}>
            <div className={s.rowBody}>{render(item, update(i), i + 1)}</div>
            <div className={s.rowTools}>
              {reorder && (
                <>
                  <button
                    type="button"
                    className={s.tool}
                    aria-label={t().editor.rowUp(noun, i + 1)}
                    disabled={i === 0}
                    onClick={() => onChange(moved(items, i, i - 1))}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={s.tool}
                    aria-label={t().editor.rowDown(noun, i + 1)}
                    disabled={i === items.length - 1}
                    onClick={() => onChange(moved(items, i, i + 1))}
                  >
                    ↓
                  </button>
                </>
              )}
              <button
                type="button"
                className={s.tool}
                aria-label={t().editor.rowDelete(noun, i + 1)}
                onClick={() => onChange(items.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </div>
          </li>
        ))}
      </ol>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <button type="button" className={s.addRow} onClick={() => onChange([...items, blank()])}>
        {addLabel}
      </button>
    </div>
  );
}
