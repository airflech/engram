import { useEffect, useState } from "react";
import { NumberForm } from "../../design-system/components";
import { t } from "../../i18n";
import { useBackend } from "../../lib/backend";
import { useLibrary } from "../library/library";
import s from "./Settings.module.css";

/** How much new material today's review takes in. */
export function NewPerDay() {
  const backend = useBackend();
  const { refresh } = useLibrary();
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    backend.newPerDay().then(
      (n) => live && setCount(n),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [backend]);
  if (count === null) return null;
  const w = t().settings;
  return (
    <section className={s.section} aria-labelledby="new-title">
      <h2 id="new-title" className={s.title}>
        {w.newTitle}
      </h2>
      <p className={s.note}>{w.newNote}</p>
      <NumberForm
        label={w.newPerDay}
        initial={count}
        max={1000}
        words={{
          save: t().common.save,
          saved: w.newSaved,
          invalid: t().stats.badGoal,
          failed: w.newFailed,
        }}
        onSave={async (n) => {
          await backend.setNewPerDay(n);
          await refresh();
        }}
      />
    </section>
  );
}
