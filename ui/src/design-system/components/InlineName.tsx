import { useEffect, useId, useRef, useState } from "react";
import s from "./InlineName.module.css";

export interface InlineNameProps {
  /** Accessible label, e.g. "Название новой темы". */
  label: string;
  initial?: string;
  placeholder?: string;
  /** Save the name; reject with a message to show it and keep editing. */
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
  /** Indent in the topic tree. */
  depth?: number;
}

/**
 * Edits a name in place of a row. Enter saves, Escape cancels; leaving an
 * empty or unchanged field cancels too.
 */
export function InlineName({
  label,
  initial = "",
  placeholder,
  onSubmit,
  onCancel,
  depth = 0,
}: InlineNameProps) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const submit = async () => {
    if (busy) return;
    const name = value.trim();
    if (!name || name === initial.trim()) return onCancel();
    setBusy(true);
    try {
      await onSubmit(name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
      input.current?.focus();
    }
  };

  return (
    <div className={s.root} style={{ paddingLeft: depth * 16 }}>
      <input
        ref={input}
        className={s.input}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        placeholder={placeholder}
        value={value}
        // Not disabled: that would drop the focus, and Escape with it.
        readOnly={busy}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        onBlur={() => {
          if (!error && !busy) void submit();
        }}
      />
      {error && (
        <p id={errorId} className={s.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
