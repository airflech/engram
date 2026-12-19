import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Kbd } from "../../design-system/components";
import type { Command } from "./commands";
import { search } from "./commands";
import s from "./Palette.module.css";
import { t } from "../../i18n";

const SHOWN = 30;

export interface CommandPaletteProps {
  open: boolean;
  commands: readonly Command[];
  onClose: () => void;
}

/** Search for any command or topic and run it from the keyboard. */
export function CommandPalette({ open, commands, onClose }: CommandPaletteProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const found = useMemo(() => search(commands, query).slice(0, SHOWN), [commands, query]);
  const current = Math.min(active, Math.max(0, found.length - 1));

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery("");
      setActive(0);
      dialog.showModal();
      input.current?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    document.getElementById(`${listId}-${current}`)?.scrollIntoView?.({ block: "nearest" });
  }, [current, listId]);

  const runAt = (i: number) => {
    const c = found[i];
    if (!c) return;
    onClose();
    c.run();
  };

  return (
    <dialog
      ref={ref}
      className={s.palette}
      aria-label={t().palette.label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <>
          <input
            className={s.input}
            role="combobox"
            aria-label={t().palette.input}
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={found.length ? `${listId}-${current}` : undefined}
            aria-autocomplete="list"
            placeholder={t().palette.placeholder}
            ref={input}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const step = e.key === "ArrowDown" ? 1 : -1;
                setActive((current + step + found.length) % Math.max(1, found.length));
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "Enter") {
                e.preventDefault();
                runAt(current);
              }
            }}
          />
          {found.length ? (
            <ul id={listId} role="listbox" aria-label={t().palette.found} className={s.list}>
              {found.map((c, i) => (
                <li
                  key={c.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === current}
                  className={s.option}
                  onMouseMove={() => setActive(i)}
                  onClick={() => runAt(i)}
                >
                  <span className={s.optionTitle}>{c.title}</span>
                  {c.hint && <span className={s.hint}>{c.hint}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.empty} role="status">
              {t().palette.nothing}
            </p>
          )}
          <p className={s.keys}>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {t().palette.keys[0]}, <Kbd>Enter</Kbd> {t().palette.keys[1]},{" "}
            <Kbd>Esc</Kbd> {t().palette.keys[2]}
          </p>
        </>
      )}
    </dialog>
  );
}
