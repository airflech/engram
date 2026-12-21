import { useEffect, useState } from "react";
import { NumberForm } from "../../design-system/components";
import { t } from "../../i18n";
import { useBackend } from "../../lib/backend";
import { useLibrary } from "../library/library";
import s from "./Settings.module.css";

/**
 * Minutes a day reviews grow to in half a year with `count` new exercises
 * every day: about 11 answers a day for each, 25 seconds an answer, as played
 * through with the scheduler. Rounded, for it is no more than a guess.
 */
const minutesLater = (count: number) => Math.max(5, Math.round((count * 11 * 25) / 60 / 5) * 5);

/** How much new material today's review takes in. */
export function NewPerDay() {
  const backend = useBackend();
  const { refresh } = useLibrary();
  const [count, setCount] = useState<number | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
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
  const current = saved ?? count;
  return (
    <section className={s.section} aria-labelledby="new-title">
      <h2 id="new-title" className={s.title}>
        {w.newTitle}
      </h2>
      <p className={s.note}>{w.newNote}</p>
      {current > 0 && <p className={s.note}>{w.newLoad(current, minutesLater(current))}</p>}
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
          setSaved(n);
          await refresh();
        }}
      />
    </section>
  );
}
