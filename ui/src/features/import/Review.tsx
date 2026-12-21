import { useState } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, RadioList, TextField } from "../../design-system/components";
import { t } from "../../i18n";
import { ApiError } from "../../lib/api";
import { useBackend } from "../../lib/backend";
import type { ImportPreview, ImportReport, PreviewDeck } from "../../lib/bindings";
import { useLibrary } from "../library/library";
import { capitalized, exercises, leftOut, pictures } from "./words";
import s from "./Import.module.css";

const NEW = "new";

const countDecks = (ds: PreviewDeck[]): number =>
  ds.reduce((n, d) => n + 1 + countDecks(d.decks), 0);

function Tree({ decks }: { decks: PreviewDeck[] }) {
  return (
    <ul className={s.tree}>
      {decks.map((d, i) => (
        <li key={`${d.name}-${i}`}>
          <span className={s.deckName}>{d.name}</span>
          <span className={s.deckCount}>
            {d.exercises > 0 ? exercises(d.exercises) : t().import.noExercises}
            {d.rejected > 0 && `, ${leftOut(d.rejected)}`}
          </span>
          {d.decks.length > 0 && <Tree decks={d.decks} />}
        </li>
      ))}
    </ul>
  );
}

export interface ReviewProps {
  preview: ImportPreview;
  /** Leaves without adding, e.g. "Выбрать другой". */
  backLabel: string;
  /** Starts over after adding, e.g. "Импортировать ещё". */
  moreLabel: string;
  /** Back to where the exercises came from; `problem` says why, if not by choice. */
  onBack: (problem?: string) => void;
}

/** What was read and where to add it; then what was added. */
export function Review({ preview, backLabel, moreLabel, onBack }: ReviewProps) {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const { go } = useNavigation();
  const [done, setDone] = useState<{ report: ImportReport; where: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(NEW);
  const [spaceName, setSpaceName] = useState(preview.title);

  const spaces = state.status === "ready" ? state.summary.spaces : [];

  const confirm = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const id = target === NEW ? null : Number(target);
      const report = await backend.importPending(
        id === null ? { type: "new_space", name: spaceName } : { type: "space", id },
      );
      await refresh();
      const where = id === null ? spaceName.trim() : (spaces.find((x) => x.id === id)?.name ?? "");
      setDone({ report, where });
    } catch (error) {
      if (error instanceof ApiError && error.kind === "not_found")
        return onBack(t().import.readAgain);
      setProblem(
        error instanceof ApiError && error.kind === "duplicate"
          ? t().import.spaceTaken
          : t().import.importFailed,
      );
    } finally {
      setBusy(false);
    }
  };

  const alert = problem && (
    <p className={s.problem} role="alert">
      {problem}
    </p>
  );

  if (done) {
    const { report, where } = done;
    const firstDeck =
      state.status === "ready"
        ? state.summary.spaces
            .find((x) => x.id === report.spaceId)
            ?.decks.find((d) => d.parentId === null)
        : undefined;
    return (
      <div className={s.page}>
        <h1 className={s.title}>
          {report.exercisesAdded > 0
            ? t().import.added(report.exercisesAdded)
            : t().import.nothingNew}
        </h1>
        <ul className={s.facts}>
          <li>{t().import.into(where)}</li>
          {report.decksCreated > 0 && <li>{t().import.newTopics(report.decksCreated)}</li>}
          {report.pictures > 0 && <li>{t().import.pictures(report.pictures)}</li>}
          {report.duplicates > 0 && <li>{t().import.duplicates(report.duplicates)}</li>}
          {report.rejected > 0 && <li>{t().import.rejected(report.rejected)}</li>}
        </ul>
        <div className={s.actions}>
          {firstDeck && (
            <Button onClick={() => go({ name: "deck", deckId: firstDeck.id })}>
              {t().import.open(firstDeck.name)}
            </Button>
          )}
          <Button variant="quiet" onClick={() => onBack()}>
            {moreLabel}
          </Button>
        </div>
      </div>
    );
  }

  const options = [
    { value: NEW, label: t().import.newSpace },
    ...spaces.map((x) => ({ value: String(x.id), label: t().import.intoSpace(x.name) })),
  ];
  const nameMissing = target === NEW && !spaceName.trim();
  return (
    <div className={s.page}>
      <h1 className={s.title}>{preview.title}</h1>
      {preview.description && <p className={s.lead}>{preview.description}</p>}
      <p className={s.summary}>
        {preview.exercises > 0
          ? t().import.summary(preview.exercises, countDecks(preview.decks))
          : t().import.noneValid}
        {preview.pictures > 0 && `, ${pictures(preview.pictures)}`}.
      </p>

      <section className={s.section} aria-labelledby="import-topics">
        <h2 id="import-topics" className={s.sectionTitle}>
          {t().import.topics}
        </h2>
        <Tree decks={preview.decks} />
      </section>

      {preview.issues.length > 0 && (
        <section className={s.section} aria-labelledby="import-issues">
          <h2 id="import-issues" className={s.sectionTitle}>
            {preview.rejected > 0 ? capitalized(leftOut(preview.rejected)) : t().import.remarks}
          </h2>
          <p className={s.note}>{t().import.rest}</p>
          <ul className={s.issues}>
            {preview.issues.map((issue, i) => (
              <li key={i}>
                <span className={s.issueAt}>
                  {issue.at}
                  {issue.path && <code className={s.path}>{issue.path}</code>}
                </span>
                <span>{capitalized(issue.message)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.exercises > 0 && (
        <section className={s.section} aria-labelledby="import-target">
          <h2 id="import-target" className={s.sectionTitle}>
            {t().import.whereTo}
          </h2>
          <div className={s.target}>
            <RadioList
              label={t().import.space}
              options={options}
              value={target}
              onChange={setTarget}
            />
            {target === NEW && (
              <TextField
                label={t().import.spaceName}
                value={spaceName}
                onChange={(e) => setSpaceName(e.target.value)}
                error={nameMissing ? t().import.nameSpace : undefined}
              />
            )}
            {target !== NEW && <p className={s.note}>{t().import.merge}</p>}
          </div>
        </section>
      )}

      {alert}
      <div className={s.actions}>
        {preview.exercises > 0 && (
          <Button disabled={busy || nameMissing} onClick={() => void confirm()}>
            {busy ? t().import.importing : t().import.importN(preview.exercises)}
          </Button>
        )}
        <Button variant="quiet" onClick={() => onBack()}>
          {backLabel}
        </Button>
      </div>
    </div>
  );
}
