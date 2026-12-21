import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigation, type StudySource } from "../../app/navigation";
import { Button, Print, Progress } from "../../design-system/components";
import { useBackend } from "../../lib/backend";
import type { Answer, DeckId, ExerciseId, QueueCard } from "../../lib/bindings";
import { previewText } from "../../lib/exercise";
import { withMod } from "../../lib/keys";
import { useShortcut } from "../../lib/useShortcut";
import { useLibrary } from "../library/library";
import { strokesOf } from "../library/print";
import { findDeck, pathOf, subtree } from "../library/tree";
import { Card } from "./Card";
import {
  counter,
  recalledNow,
  current,
  finished,
  next,
  record,
  start,
  summarize,
  undo,
  type Session,
} from "./session";
import s from "./Session.module.css";
import { t } from "../../i18n";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; session: Session };

/** Today's review, one exercise at a time, without the topic tree in the way. */
export function SessionRoute({ now, source }: { now: () => Date; source?: StudySource }) {
  const words = t().session.sources[source?.type ?? "today"];
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const { go } = useNavigation();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [ended, setEnded] = useState(false);
  const [startedAt] = useState(now);

  useEffect(() => {
    let live = true;
    const queue =
      source?.type === "deck"
        ? backend.deckQueue(source.deckId)
        : source?.type === "mistakes"
          ? backend.mistakesQueue(startedAt)
          : backend.todayQueue(startedAt, source?.type === "more");
    queue.then(
      (queue) => live && setLoad({ status: "ready", session: start(queue) }),
      () => live && setLoad({ status: "error" }),
    );
    return () => {
      live = false;
    };
    // The source is fixed for the life of the screen; App remounts it for another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, startedAt]);

  const update = (f: (s: Session) => Session) =>
    setLoad((l) => (l.status === "ready" ? { ...l, session: f(l.session) } : l));
  const leave = () => {
    void refresh();
    go(source?.type === "deck" ? { name: "deck", deckId: source.deckId } : { name: "today" });
  };
  const session = load.status === "ready" ? load.session : null;
  const done = session !== null && (ended || finished(session));
  const stop = () => {
    if (!session?.answered.length) leave();
    else setEnded(true);
  };
  // One answer or undo at a time, so an undo never lands on another answer.
  const saving = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  const answer = async (id: ExerciseId, given: Answer, ms: number) => {
    if (saving.current) throw new Error("still saving");
    saving.current = true;
    try {
      const result = await backend.answer(id, given, ms);
      setProblem(null);
      update((x) => record(x, result, ms, now()));
      return result;
    } finally {
      saving.current = false;
    }
  };
  const last = session?.answered.at(-1);
  const takeBack = async () => {
    if (!last || saving.current) return;
    saving.current = true;
    try {
      await backend.undoAnswer(last.id);
      setProblem(null);
      setEnded(false);
      update(undo);
    } catch {
      setProblem(t().session.undoFailed);
    } finally {
      saving.current = false;
    }
  };
  useShortcut("z", () => void takeBack(), {
    mod: true,
    enabled: last !== undefined,
    yieldToText: true,
  });
  useShortcut("Escape", stop, { enabled: session !== null && !done });

  const crumb = (deckId: DeckId) => {
    if (state.status !== "ready") return "";
    const at = findDeck(state.summary, deckId);
    return at
      ? pathOf(at.space, deckId)
          .map((d) => d.name)
          .join(t().common.path)
      : "";
  };

  // The print behind the work: what is answered becomes whole at once.
  const summary = state.status === "ready" ? state.summary : null;
  const answered = session?.answered;
  const strokes = useMemo(() => {
    if (!summary) return [];
    const at = source?.type === "deck" ? findDeck(summary, source.deckId) : null;
    return strokesOf(summary, {
      recalled: recalledNow(answered ?? []),
      ...(at && { decks: new Set(subtree(at.space, at.deck.id).map((d) => d.id)) }),
    });
  }, [summary, answered, source]);
  const strokeOf = (id: ExerciseId | undefined) => {
    const i = id === undefined ? -1 : strokes.findIndex((x) => x.ids.includes(id));
    return i < 0 ? undefined : i;
  };

  if (load.status === "loading")
    return (
      <p className={s.status} role="status">
        {t().session.collecting}
      </p>
    );
  if (load.status === "error" || !session) {
    return (
      <Centered>
        <p role="alert">{words.failed}</p>
        <Button variant="quiet" onClick={leave}>
          {t().common.back}
        </Button>
      </Centered>
    );
  }
  if (!session.cards.length) {
    return (
      <Centered>
        <h1 className={s.doneTitle}>{words.emptyTitle}</h1>
        <p className={s.doneText}>{words.emptyText}</p>
        <Button autoFocus onClick={leave}>
          {t().common.done}
        </Button>
      </Centered>
    );
  }
  if (done)
    return (
      <Summary
        session={session}
        print={strokes.length > 0 && <Print strokes={strokes} className={s.donePrint} />}
        title={words.doneTitle}
        problem={problem}
        onDone={leave}
        onUndo={() => void takeBack()}
      />
    );

  const count = counter(session);
  const main =
    count.phase === "first"
      ? t().progress.of(count.at, count.total)
      : t().session.repeatsLeft(count.left);
  const extra =
    count.phase === "first" && count.toRepeat > 0 ? t().session.toRepeat(count.toRepeat) : "";
  const card = current(session) as QueueCard;
  const ink = summary ? findDeck(summary, card.exercise.deckId)?.deck.ink : undefined;
  const focus = strokeOf(card.exercise.id);
  const healed = last && last.rating !== "again" ? strokeOf(last.id) : undefined;
  return (
    <div className={s.screen} data-ink={ink}>
      {strokes.length > 0 && (
        <div className={s.art}>
          <Print
            strokes={strokes.map((x) => ({ retention: x.retention }))}
            {...(focus !== undefined && { now: focus })}
            {...(healed !== undefined && { healed })}
          />
        </div>
      )}
      <header className={s.bar}>
        <Button variant="quiet" shortcut="Esc" onClick={stop}>
          {t().session.finish}
        </Button>
        <Progress
          value={session.position}
          max={session.cards.length}
          label={t().session.label}
          text={[main, extra].filter(Boolean).join(", ")}
        />
        <span className={s.count}>
          {main}
          {extra && <span className={s.countExtra}>{extra}</span>}
        </span>
        <Button
          variant="quiet"
          className={s.undo}
          shortcut={withMod("Z")}
          disabled={!last}
          onClick={() => void takeBack()}
        >
          {t().session.undo}
        </Button>
      </header>
      <main className={s.stage}>
        {problem && (
          <p className={s.undoProblem} role="alert">
            {problem}
          </p>
        )}
        <Card
          key={`${session.position}-${session.undone}`}
          card={card}
          crumb={crumb(card.exercise.deckId)}
          now={now}
          onAnswer={(given, ms) => answer(card.exercise.id, given, ms)}
          onNext={() => update(next)}
        />
      </main>
    </div>
  );
}

function Centered({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className={s.screen}>
      <main className={s.finish} data-aside={aside ? "" : undefined}>
        <div className={s.centered}>{children}</div>
        {aside}
      </main>
    </div>
  );
}

function Summary({
  session,
  title,
  print,
  problem,
  onDone,
  onUndo,
}: {
  session: Session;
  title: string;
  print: ReactNode;
  problem: string | null;
  onDone: () => void;
  onUndo: () => void;
}) {
  const sum = summarize(session.answered);
  const answeredIds = new Set(session.answered.map((a) => a.id));
  const left = new Set(session.cards.map((c) => c.exercise.id).filter((id) => !answeredIds.has(id)))
    .size;
  const byId = new Map<ExerciseId, QueueCard>(session.cards.map((c) => [c.exercise.id, c]));
  return (
    <Centered aside={print}>
      <h1 className={s.doneTitle}>{left ? t().session.interrupted : title}</h1>
      <p className={s.doneText}>
        {t().session.summary(sum.exercises, sum.minutes, sum.firstTry, left)}
      </p>
      {sum.forgotten.length > 0 && (
        <section className={s.forgotten} aria-labelledby="forgotten">
          <h2 id="forgotten" className={s.forgottenTitle}>
            {t().session.forgotten}
          </h2>
          <ul>
            {sum.forgotten.map((id) => {
              const c = byId.get(id);
              return c ? <li key={id}>{previewText(c.exercise.exercise)}</li> : null;
            })}
          </ul>
        </section>
      )}
      {problem && (
        <p className={s.undoProblem} role="alert">
          {problem}
        </p>
      )}
      <div className={s.doneActions}>
        <Button autoFocus onClick={onDone}>
          {t().common.done}
        </Button>
        <Button variant="quiet" shortcut={withMod("Z")} onClick={onUndo}>
          {t().session.undoLast}
        </Button>
      </div>
    </Centered>
  );
}
