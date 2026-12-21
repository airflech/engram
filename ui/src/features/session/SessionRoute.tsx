import { useEffect, useState } from "react";
import { useNavigation, type StudySource } from "../../app/navigation";
import { Button, Progress } from "../../design-system/components";
import { useBackend } from "../../lib/backend";
import type { DeckId, ExerciseId, QueueCard } from "../../lib/bindings";
import { previewText } from "../../lib/exercise";
import { useShortcut } from "../../lib/useShortcut";
import { useLibrary } from "../library/library";
import { findDeck, pathOf } from "../library/tree";
import { Card } from "./Card";
import {
  counter,
  current,
  finished,
  next,
  record,
  start,
  summarize,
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
          : backend.todayQueue(startedAt);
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
  if (done) return <Summary session={session} title={words.doneTitle} onDone={leave} />;

  const count = counter(session);
  const main =
    count.phase === "first"
      ? t().progress.of(count.at, count.total)
      : t().session.repeatsLeft(count.left);
  const extra =
    count.phase === "first" && count.toRepeat > 0 ? t().session.toRepeat(count.toRepeat) : "";
  const card = current(session) as QueueCard;
  const update = (f: (s: Session) => Session) =>
    setLoad((l) => (l.status === "ready" ? { ...l, session: f(l.session) } : l));

  return (
    <div className={s.screen}>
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
      </header>
      <main className={s.stage}>
        <Card
          key={session.position}
          card={card}
          crumb={crumb(card.exercise.deckId)}
          now={now}
          onAnswered={(result, ms) => update((x) => record(x, result, ms, now()))}
          onNext={() => update(next)}
        />
      </main>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className={s.screen}>
      <main className={s.centered}>{children}</main>
    </div>
  );
}

function Summary({
  session,
  title,
  onDone,
}: {
  session: Session;
  title: string;
  onDone: () => void;
}) {
  const sum = summarize(session.answered);
  const answeredIds = new Set(session.answered.map((a) => a.id));
  const left = new Set(session.cards.map((c) => c.exercise.id).filter((id) => !answeredIds.has(id)))
    .size;
  const byId = new Map<ExerciseId, QueueCard>(session.cards.map((c) => [c.exercise.id, c]));
  return (
    <Centered>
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
      <Button autoFocus onClick={onDone}>
        {t().common.done}
      </Button>
    </Centered>
  );
}
