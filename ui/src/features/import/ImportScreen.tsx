import { useState, type DragEvent } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, RadioList, TextArea, TextField } from "../../design-system/components";
import { ApiError } from "../../lib/api";
import { useBackend } from "../../lib/backend";
import type { ImportPreview, ImportReport, PreviewDeck } from "../../lib/bindings";
import { useLibrary } from "../library/library";
import { aiPrompt } from "./aiPrompt";
import { capitalized, exercises, leftOut, pictures } from "./words";
import s from "./Import.module.css";
import { t } from "../../i18n";

const ACCEPT = ".engram,.json,.apkg,.colpkg,.csv,.tsv,.txt";
const NEW = "new";

type Stage =
  | { name: "choose" }
  | { name: "preview"; preview: ImportPreview }
  | { name: "done"; report: ImportReport; where: string };

/** The learner's words for why a file could not be read. */
function readError(error: unknown): string {
  if (error instanceof ApiError && error.kind === "bad_pack") {
    return `${capitalized(error.message)}.`;
  }
  return t().import.readFailed;
}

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

/** Bring exercises in: a file, or what an AI chat wrote from our request. */
export function ImportScreen() {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const { go } = useNavigation();
  const [stage, setStage] = useState<Stage>({ name: "choose" });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pasted, setPasted] = useState("");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState("30");
  const [copied, setCopied] = useState(false);
  const [target, setTarget] = useState(NEW);
  const [spaceName, setSpaceName] = useState("");

  const spaces = state.status === "ready" ? state.summary.spaces : [];

  const read = async (load: () => Promise<ImportPreview>) => {
    setBusy(true);
    setProblem(null);
    try {
      const preview = await load();
      setSpaceName(preview.title);
      setTarget(NEW);
      setStage({ name: "preview", preview });
    } catch (error) {
      setProblem(readError(error));
    } finally {
      setBusy(false);
    }
  };

  const onFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) void read(() => backend.readImport(file));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    onFiles(e.dataTransfer.files);
  };

  const copyPrompt = async () => {
    const n = Math.min(200, Math.max(1, Number.parseInt(count, 10) || 30));
    try {
      await navigator.clipboard.writeText(aiPrompt(topic, n));
      setCopied(true);
    } catch {
      setProblem(t().import.copyFailed);
    }
  };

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
      setStage({ name: "done", report, where });
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.kind === "duplicate"
          ? t().import.spaceTaken
          : error instanceof ApiError && error.kind === "not_found"
            ? t().import.readAgain
            : t().import.importFailed,
      );
      if (error instanceof ApiError && error.kind === "not_found") setStage({ name: "choose" });
    } finally {
      setBusy(false);
    }
  };

  const alert = problem && (
    <p className={s.problem} role="alert">
      {problem}
    </p>
  );

  if (stage.name === "done") {
    const { report, where } = stage;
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
          <Button variant="quiet" onClick={() => setStage({ name: "choose" })}>
            {t().import.more}
          </Button>
        </div>
      </div>
    );
  }

  if (stage.name === "preview") {
    const { preview } = stage;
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
          <Button variant="quiet" onClick={() => setStage({ name: "choose" })}>
            {t().import.pickOther}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={s.page}>
      <h1 className={s.title}>{t().import.title}</h1>
      <p className={s.lead}>{t().import.lead}</p>

      <section className={s.section} aria-labelledby="import-file">
        <h2 id="import-file" className={s.sectionTitle}>
          {t().import.fromFile}
        </h2>
        <div
          className={s.drop}
          data-dragging={dragging || undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <label className={s.pick}>
            <input
              className={s.file}
              type="file"
              accept={ACCEPT}
              disabled={busy}
              onChange={(e) => {
                onFiles(e.target.files);
                e.target.value = "";
              }}
            />
            {t().import.pickFile}
          </label>
          <span className={s.dropHint}>{t().import.orDrop}</span>
          <ul className={s.formats}>
            <li>{t().import.formatEngram}</li>
            <li>{t().import.formatAnki}</li>
            <li>{t().import.formatCsv}</li>
          </ul>
        </div>
      </section>

      <section className={s.section} aria-labelledby="import-ai">
        <h2 id="import-ai" className={s.sectionTitle}>
          {t().import.withAi}
        </h2>
        <ol className={s.steps}>
          <li>
            <p>{t().import.aiLead}</p>
            <div className={s.promptFields}>
              <TextField
                label={t().import.topic}
                placeholder={t().import.topicPlaceholder}
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  setCopied(false);
                }}
              />
              <TextField
                label={t().import.count}
                type="number"
                min={1}
                max={200}
                value={count}
                onChange={(e) => {
                  setCount(e.target.value);
                  setCopied(false);
                }}
                className={s.count}
              />
            </div>
            <Button variant="graphite" onClick={() => void copyPrompt()}>
              {copied ? t().import.copied : t().import.copy}
            </Button>
          </li>
          <li>
            <p>{t().import.pasteLead}</p>
            <TextArea
              label={t().import.aiAnswer}
              matter
              rows={5}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
            />
            <Button
              disabled={busy || !pasted.trim()}
              onClick={() => void read(() => backend.readImportText(pasted))}
            >
              {t().common.check}
            </Button>
          </li>
        </ol>
      </section>
      {alert}
      {busy && <p role="status">{t().import.reading}</p>}
    </div>
  );
}
