import { useEffect, useMemo, useState } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, InkChoice, Print, TextField, Trace } from "../../design-system/components";
import { inkStyle, type Ink } from "../../design-system/ink";
import { retentionLabel } from "../../design-system/retention";
import { useBackend } from "../../lib/backend";
import type { DeckId, ExerciseView } from "../../lib/bindings";
import { kindLabel, previewText, searchText } from "../../lib/exercise";
import { useShortcut } from "../../lib/useShortcut";
import { useLibrary } from "../library/library";
import { strokesOf } from "../library/print";
import { childrenOf, findDeck, pathOf, subtree } from "../library/tree";
import { exercisesCount } from "../library/words";
import s from "./DeckScreen.module.css";
import { t } from "../../i18n";

type Load =
  { status: "loading" } | { status: "ready"; items: ExerciseView[] } | { status: "error" };

/** A topic: its exercises, sub-topics and how well it is remembered. */
export function DeckScreen({ deckId }: { deckId: DeckId }) {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const { go } = useNavigation();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [inkProblem, setInkProblem] = useState(false);

  const summary = state.status === "ready" ? state.summary : null;
  useEffect(() => {
    let live = true;
    backend
      .listExercises(deckId)
      .then((items) => live && setLoad({ status: "ready", items }))
      .catch(() => live && setLoad({ status: "error" }));
    return () => {
      live = false;
    };
  }, [backend, deckId, summary]);

  const add = () => go({ name: "new-exercise", deckId });
  useShortcut("n", add);

  const items = useMemo(() => (load.status === "ready" ? load.items : []), [load]);
  const tags = useMemo(
    () => [...new Set(items.flatMap((e) => e.tags))].sort((a, b) => a.localeCompare(b, "ru")),
    [items],
  );
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("ru");
    return items.filter(
      (e) =>
        (tag === null || e.tags.includes(tag)) &&
        (!q ||
          searchText(e.exercise).toLocaleLowerCase("ru").includes(q) ||
          e.tags.some((t) => t.toLocaleLowerCase("ru").includes(q))),
    );
  }, [items, query, tag]);

  const recall = useMemo(
    () => new Map(summary?.print.map((m) => [m.exerciseId, m.retention])),
    [summary],
  );
  const print = useMemo(() => {
    const at = summary && findDeck(summary, deckId);
    if (!at) return [];
    return strokesOf(summary, { decks: new Set(subtree(at.space, deckId).map((d) => d.id)) });
  }, [summary, deckId]);

  const paint = async (ink: Ink) => {
    try {
      await backend.setDeckInk(deckId, ink);
      setInkProblem(false);
      await refresh();
    } catch {
      setInkProblem(true);
    }
  };

  if (!summary) return null;
  const located = findDeck(summary, deckId);
  if (!located) {
    return (
      <div className={s.deck}>
        <h1 className={s.title}>{t().deck.goneTitle}</h1>
        <p className={s.lead}>{t().deck.goneLead}</p>
        <Button variant="quiet" onClick={() => go({ name: "today" })}>
          {t().deck.toToday}
        </Button>
      </div>
    );
  }

  const { space, deck } = located;
  const parents = pathOf(space, deck.id).slice(0, -1);
  const children = childrenOf(space, deck.id);

  return (
    <div className={s.deck} style={inkStyle(deck.ink)}>
      <div className={s.hero}>
        <div>
          <nav aria-label={t().deck.where} className={s.crumbs}>
            <span>{space.name}</span>
            {parents.map((p) => (
              <span key={p.id}>
                <span aria-hidden="true"> › </span>
                <button
                  type="button"
                  className={s.crumb}
                  onClick={() => go({ name: "deck", deckId: p.id })}
                >
                  {p.name}
                </button>
              </span>
            ))}
          </nav>
          <h1 className={s.title}>{deck.name}</h1>
          <div className={s.meta}>
            <span>{exercisesCount(deck.exercises)}</span>
            {deck.due > 0 && <span>{t().deck.dueToday(deck.due)}</span>}
            {deck.retention !== null && (
              <span className={s.retention}>
                <Trace retention={deck.retention} />
                {retentionLabel(deck.retention)}
              </span>
            )}
          </div>

          <div className={s.actions}>
            <Button shortcut="N" onClick={add}>
              {t().deck.add}
            </Button>
            {(deck.exercises > 0 || children.length > 0) && (
              <Button
                variant="quiet"
                onClick={() => go({ name: "session", source: { type: "deck", deckId: deck.id } })}
              >
                {t().deck.reviewAll}
              </Button>
            )}
          </div>

          <div className={s.ink}>
            <InkChoice label={t().deck.ink} value={deck.ink} onChange={(ink) => void paint(ink)} />
            {inkProblem && (
              <p role="alert" className={s.problem}>
                {t().deck.inkFailed}
              </p>
            )}
          </div>
        </div>
        {print.length > 0 && <Print strokes={print} className={s.print} />}
      </div>

      {children.length > 0 && (
        <section className={s.section} aria-labelledby="subtopics">
          <h2 id="subtopics" className={s.sectionTitle}>
            {t().deck.subtopics}
          </h2>
          <ul className={s.subtopics}>
            {children.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={s.subtopic}
                  onClick={() => go({ name: "deck", deckId: c.id })}
                >
                  <span className={s.subtopicName}>{c.name}</span>
                  <span className={s.count}>{exercisesCount(c.exercises)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={s.section} aria-labelledby="exercises">
        <h2 id="exercises" className={s.sectionTitle}>
          {t().deck.exercises}
        </h2>
        {load.status === "error" && (
          <p role="alert" className={s.lead}>
            {t().deck.loadFailed}
          </p>
        )}
        {load.status === "ready" && items.length === 0 && (
          <p className={s.lead}>{t().deck.empty}</p>
        )}
        {items.length > 0 && (
          <>
            <div className={s.filters}>
              <TextField
                label={t().deck.search}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className={s.search}
              />
              {tags.length > 0 && (
                <div className={s.tags} role="group" aria-label={t().deck.byTag}>
                  {tags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={s.tag}
                      aria-pressed={tag === t}
                      onClick={() => setTag(tag === t ? null : t)}
                    >
                      #{t}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {shown.length === 0 ? (
              <p className={s.lead}>{t().deck.notFound}</p>
            ) : (
              <ul className={s.rows}>
                {shown.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      className={s.row}
                      onClick={() => go({ name: "edit-exercise", deckId, exerciseId: e.id })}
                    >
                      <span className={s.prompt}>{previewText(e.exercise)}</span>
                      {recall.get(e.id) != null && (
                        <span className={s.recall}>
                          <Trace retention={recall.get(e.id) as number} quiet />
                        </span>
                      )}
                      <span className={s.rowMeta}>
                        {kindLabel(e.exercise.kind)}
                        {e.tags.map((t) => (
                          <span key={t}> #{t}</span>
                        ))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}
