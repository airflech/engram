import { useState, type FormEvent } from "react";
import { Button } from "./Button";
import { TextField } from "./TextField";
import s from "./NumberForm.module.css";

export interface NumberFormProps {
  label: string;
  initial: number;
  /** The largest number accepted; the smallest is 0. */
  max: number;
  words: { save: string; saved: string; invalid: string; failed: string };
  /** Omitted while the number cannot be changed. */
  onSave?: ((value: number) => Promise<void>) | undefined;
}

/** One whole number with its own save button, for a setting. */
export function NumberForm({ label, initial, max, words, onSave }: NumberFormProps) {
  const [value, setValue] = useState(String(initial));
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = value.trim();
    if (!/^\d+$/.test(text) || Number(text) > max) {
      setError(words.invalid);
      return;
    }
    setError(undefined);
    try {
      await onSave?.(Number(text));
      setSaved(true);
    } catch {
      setError(words.failed);
    }
  };
  return (
    <>
      <form className={s.form} onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label={label}
          inputMode="numeric"
          value={value}
          error={error}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
        />
        <Button type="submit" variant="quiet" disabled={!onSave}>
          {words.save}
        </Button>
      </form>
      {saved && (
        <p className={s.saved} role="status">
          {words.saved}
        </p>
      )}
    </>
  );
}
