import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Dialog, Matter } from "../../design-system/components";
import { t } from "../../i18n";
import { useBackend } from "../../lib/backend";
import type { BatchId, Exercise, WaitingBatch } from "../../lib/bindings";
import { kindLabel } from "../../lib/exercise";
import { Answer, Question } from "../editor/Preview";
import { useLibrary } from "../library/library";
import { when } from "../settings/format";
import s from "./Assistant.module.css";
import { clientName, placeName } from "./words";

/** Additions of AI programs the learner has not let into the library yet. */
export function WaitingScreen() {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const [list, setList] = useState<WaitingBatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState<WaitingBatch | null>(null);
  const [status, setStatus] = useState<{ failed: boolean; text: string } | null>(null);
  const headline = useRef<HTMLHeadingElement>(null);

  const summary = state.status === "ready" ? state.summary : null;
  useEffect(() => {
    let live = true;
    backend.mcpWaiting().then(
      (found) => live && setList(found),
      () => live && setStatus({ failed: true, text: t().waiting.loadFailed }),
    );
    return () => {
      live = false;
    };
  }, [backend, summary]);

  const w = t().waiting;
  const settle = async (id: BatchId, work: () => Promise<string>) => {
    setBusy(true);
    setStatus(null);
    try {
      const text = await work();
      setList((now) => now && now.filter((b) => b.id !== id));
      setStatus({ failed: false, text });
      // The button that had the focus is gone with its addition.
      headline.current?.focus();
    } catch {
      setStatus({ failed: true, text: w.failed });
    }
    await refresh();
    setBusy(false);
  };

  return (
    <div className={s.page}>
      <h1 ref={headline} tabIndex={-1} className={s.headline}>
        {w.title}
      </h1>
      <p className={s.lead}>{list?.length === 0 ? w.empty : w.lead}</p>
      {status && (
        <p className={s.status} role={status.failed ? "alert" : "status"}>
          {status.text}
        </p>
      )}
      {list?.map((batch) => (
        <Addition
          key={batch.id}
          batch={batch}
          busy={busy}
          onAccept={(without) =>
            void settle(batch.id, async () => {
              const added = await backend.acceptMcpBatch(batch.id, without);
              return added > 0 ? w.added(added) : w.nothingNew;
            })
          }
          onDiscard={() => setDiscarding(batch)}
        />
      ))}
      <Dialog
        open={discarding !== null}
        title={w.discardTitle}
        onClose={() => setDiscarding(null)}
        actions={
          <>
            <Button variant="quiet" onClick={() => setDiscarding(null)}>
              {t().common.cancel}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const batch = discarding;
                setDiscarding(null);
                if (!batch) return;
                void settle(batch.id, async () => {
                  await backend.discardMcpBatch(batch.id);
                  return w.discarded;
                });
              }}
            >
              {t().common.delete}
            </Button>
          </>
        }
      >
        <p>
          {w.discardText} {t().common.cannotUndo}
        </p>
      </Dialog>
    </div>
  );
}

function Addition({
  batch,
  busy,
  onAccept,
  onDiscard,
}: {
  batch: WaitingBatch;
  busy: boolean;
  onAccept: (without: number[]) => void;
  onDiscard: () => void;
}) {
  const [without, setWithout] = useState<ReadonlySet<number>>(new Set());
  const w = t().waiting;
  const total = batch.exercises.length;
  const chosen = total - without.size;
  const fresh = batch.newTopics > 0 ? batch.place.slice(-batch.newTopics) : [];
  const title = `waiting-${batch.id}`;
  return (
    <section className={s.addition} aria-labelledby={title}>
      <h2 id={title} className={s.additionTitle}>
        {placeName(batch.place)}
      </h2>
      <p className={s.note}>
        {clientName(batch.client)}, {when(batch.createdAt)}
        {total > 0 && `, ${t().count.exercises(total)}`}.
        {fresh.length > 0 && ` ${w.newTopics(fresh)}`}
      </p>
      {total > 0 && (
        <ul className={s.exercises}>
          {batch.exercises.map((exercise, i) => (
            <Item
              key={i}
              exercise={exercise}
              number={i + 1}
              included={!without.has(i)}
              onChange={(included) => {
                const next = new Set(without);
                if (included) next.delete(i);
                else next.add(i);
                setWithout(next);
              }}
            />
          ))}
        </ul>
      )}
      <div className={s.actions}>
        <Button
          disabled={busy || (total > 0 && chosen === 0)}
          onClick={() => onAccept([...without].sort((a, b) => a - b))}
        >
          {total === 0 ? w.createTopic : w.add(chosen)}
        </Button>
        <Button variant="quiet" disabled={busy} onClick={onDiscard}>
          {w.discard}
        </Button>
      </div>
    </section>
  );
}

function Item({
  exercise,
  number,
  included,
  onChange,
}: {
  exercise: Exercise;
  number: number;
  included: boolean;
  onChange: (included: boolean) => void;
}) {
  return (
    <li className={s.exercise} data-out={included ? undefined : ""}>
      <Checkbox checked={included} onChange={(e) => onChange(e.target.checked)}>
        {number}. {kindLabel(exercise.kind)}
      </Checkbox>
      <div className={s.matter}>
        <Question content={exercise} />
        <div className={s.answer}>
          <p className={s.answerLabel}>{t().waiting.answer}</p>
          <Answer content={exercise} />
        </div>
        {exercise.hint && (
          <p className={s.note}>
            {t().session.hintIs}
            <Matter inline text={exercise.hint} />
          </p>
        )}
        {exercise.explanation && <Matter className={s.note} text={exercise.explanation} />}
      </div>
    </li>
  );
}
