import { useEffect, useState } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, Progress } from "../../design-system/components";
import { useBackend } from "../../lib/backend";
import type { DeckId, ExerciseId, QueueCard } from "../../lib/bindings";
import { previewText } from "../../lib/exercise";
import { plural } from "../../lib/plural";
import { useShortcut } from "../../lib/useShortcut";
import { useLibrary } from "../library/library";
import { findDeck, pathOf } from "../library/tree";
import { exercisesCount } from "../library/words";
import { Card } from "./Card";
import { current, finished, next, record, start, summarize, type Session } from "./session";
import s from "./Session.module.css";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; session: Session };

/** Today's review, one exercise at a time, without the topic tree in the way. */
export function SessionRoute({ now }: { now: () => Date }) {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const { go } = useNavigation();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [ended, setEnded] = useState(false);
  const [startedAt] = useState(now);

  useEffect(() => {
    let live = true;
    backend.todayQueue(startedAt).then(
      (queue) => live && setLoad({ status: "ready", session: start(queue) }),
      () => live && setLoad({ status: "error" }),
    );
    return () => {
      live = false;
    };
  }, [backend, startedAt]);

  const leave = () => {
    void refresh();
    go({ name: "today" });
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
          .join(" › ")
      : "";
  };

  if (load.status === "loading")
    return (
      <p className={s.status} role="status">
        Собираем упражнения…
      </p>
    );
  if (load.status === "error" || !session) {
    return (
      <Centered>
        <p role="alert">Не удалось собрать упражнения на сегодня.</p>
        <Button variant="quiet" onClick={leave}>
          Вернуться
        </Button>
      </Centered>
    );
  }
  if (!session.cards.length) {
    return (
      <Centered>
        <h1 className={s.doneTitle}>На сегодня всё повторено</h1>
        <p className={s.doneText}>Новые упражнения появятся завтра или когда вы их добавите.</p>
        <Button autoFocus onClick={leave}>
          Готово
        </Button>
      </Centered>
    );
  }
  if (done) return <Summary session={session} onDone={leave} />;

  const card = current(session) as QueueCard;
  const update = (f: (s: Session) => Session) =>
    setLoad((l) => (l.status === "ready" ? { ...l, session: f(l.session) } : l));

  return (
    <div className={s.screen}>
      <header className={s.bar}>
        <Button variant="quiet" shortcut="Esc" onClick={stop}>
          Завершить
        </Button>
        <Progress value={session.position} max={session.cards.length} label="Сессия" />
        <span className={s.count}>{`${session.position + 1} из ${session.cards.length}`}</span>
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

function Summary({ session, onDone }: { session: Session; onDone: () => void }) {
  const sum = summarize(session.answered);
  const answeredIds = new Set(session.answered.map((a) => a.id));
  const left = new Set(session.cards.map((c) => c.exercise.id).filter((id) => !answeredIds.has(id)))
    .size;
  const byId = new Map<ExerciseId, QueueCard>(session.cards.map((c) => [c.exercise.id, c]));
  return (
    <Centered>
      <h1 className={s.doneTitle}>{left ? "Повторение прервано" : "На сегодня всё"}</h1>
      <p className={s.doneText}>
        {exercisesCount(sum.exercises)} за {sum.minutes}{" "}
        {plural(sum.minutes, "минуту", "минуты", "минут")}. С первого раза вспомнилось{" "}
        {sum.firstTry} из {sum.exercises}.
        {left > 0 && ` Ещё ${exercisesCount(left)} подождут до следующего раза.`}
      </p>
      {sum.forgotten.length > 0 && (
        <section className={s.forgotten} aria-labelledby="forgotten">
          <h2 id="forgotten" className={s.forgottenTitle}>
            Забылось — вернётся скоро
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
        Готово
      </Button>
    </Centered>
  );
}
