import { useState, type DragEvent } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, RadioList, TextArea, TextField } from "../../design-system/components";
import { ApiError } from "../../lib/api";
import { useBackend } from "../../lib/backend";
import type { ImportPreview, ImportReport, PreviewDeck } from "../../lib/bindings";
import { useLibrary } from "../library/library";
import { aiPrompt } from "./aiPrompt";
import { capitalized, exercises, leftOut, pictures, topics } from "./words";
import s from "./Import.module.css";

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
  return "Не удалось прочитать файл. Попробуйте ещё раз.";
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
            {d.exercises > 0 ? exercises(d.exercises) : "без упражнений"}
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
      setProblem("Не удалось скопировать запрос. Разрешите приложению доступ к буферу обмена.");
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
          ? "Пространство с таким названием уже есть: выберите его в списке или назовите новое иначе."
          : error instanceof ApiError && error.kind === "not_found"
            ? "Файл нужно прочитать заново: выберите его ещё раз."
            : "Не удалось импортировать. Ничего не добавлено, попробуйте ещё раз.",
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
            ? `Добавлено ${exercises(report.exercisesAdded)}`
            : "Новых упражнений нет"}
        </h1>
        <ul className={s.facts}>
          <li>В пространство «{where}».</li>
          {report.decksCreated > 0 && <li>Новых тем: {report.decksCreated}.</li>}
          {report.pictures > 0 && <li>Сохранено {pictures(report.pictures)}.</li>}
          {report.duplicates > 0 && (
            <li>Уже были в библиотеке и не добавлены повторно: {report.duplicates}.</li>
          )}
          {report.rejected > 0 && <li>Пропущены из-за ошибок: {report.rejected}.</li>}
        </ul>
        <div className={s.actions}>
          {firstDeck && (
            <Button onClick={() => go({ name: "deck", deckId: firstDeck.id })}>
              Открыть «{firstDeck.name}»
            </Button>
          )}
          <Button variant="quiet" onClick={() => setStage({ name: "choose" })}>
            Импортировать ещё
          </Button>
        </div>
      </div>
    );
  }

  if (stage.name === "preview") {
    const { preview } = stage;
    const options = [
      { value: NEW, label: "Новое пространство" },
      ...spaces.map((x) => ({ value: String(x.id), label: `В «${x.name}»` })),
    ];
    const nameMissing = target === NEW && !spaceName.trim();
    return (
      <div className={s.page}>
        <h1 className={s.title}>{preview.title}</h1>
        {preview.description && <p className={s.lead}>{preview.description}</p>}
        <p className={s.summary}>
          {preview.exercises > 0
            ? `${exercises(preview.exercises)} в ${countDecks(preview.decks) === 1 ? "одной теме" : `${topics(countDecks(preview.decks))}`}`
            : "Ни одно упражнение не прошло проверку"}
          {preview.pictures > 0 && `, ${pictures(preview.pictures)}`}.
        </p>

        <section className={s.section} aria-labelledby="import-topics">
          <h2 id="import-topics" className={s.sectionTitle}>
            Темы
          </h2>
          <Tree decks={preview.decks} />
        </section>

        {preview.issues.length > 0 && (
          <section className={s.section} aria-labelledby="import-issues">
            <h2 id="import-issues" className={s.sectionTitle}>
              {preview.rejected > 0 ? capitalized(leftOut(preview.rejected)) : "Замечания"}
            </h2>
            <p className={s.note}>
              Остальное импортируется. Чтобы добавить и эти, исправьте их в файле и импортируйте его
              ещё раз: то, что уже добавлено, не повторится.
            </p>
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
              Куда добавить
            </h2>
            <div className={s.target}>
              <RadioList
                label="Пространство"
                options={options}
                value={target}
                onChange={setTarget}
              />
              {target === NEW && (
                <TextField
                  label="Название пространства"
                  value={spaceName}
                  onChange={(e) => setSpaceName(e.target.value)}
                  error={nameMissing ? "Назовите пространство" : undefined}
                />
              )}
              {target !== NEW && (
                <p className={s.note}>
                  Темы с такими же названиями объединятся, остальные появятся рядом.
                </p>
              )}
            </div>
          </section>
        )}

        {alert}
        <div className={s.actions}>
          {preview.exercises > 0 && (
            <Button disabled={busy || nameMissing} onClick={() => void confirm()}>
              {busy ? "Импортируем…" : `Импортировать ${exercises(preview.exercises)}`}
            </Button>
          )}
          <Button variant="quiet" onClick={() => setStage({ name: "choose" })}>
            Выбрать другой
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={s.page}>
      <h1 className={s.title}>Импорт упражнений</h1>
      <p className={s.lead}>
        Из файла или из ответа нейросети. Перед добавлением покажем, что внутри и что не прошло
        проверку.
      </p>

      <section className={s.section} aria-labelledby="import-file">
        <h2 id="import-file" className={s.sectionTitle}>
          Из файла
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
            Выбрать файл
          </label>
          <span className={s.dropHint}>или перетащите его сюда</span>
          <ul className={s.formats}>
            <li>Пакет engram — .engram или .json</li>
            <li>Колода Anki — .apkg</li>
            <li>Таблица карточек — .csv: вопрос, ответ и, если нужно, теги</li>
          </ul>
        </div>
      </section>

      <section className={s.section} aria-labelledby="import-ai">
        <h2 id="import-ai" className={s.sectionTitle}>
          С помощью нейросети
        </h2>
        <ol className={s.steps}>
          <li>
            <p>Скопируйте запрос и отправьте его в любой чат с нейросетью вместе с конспектом.</p>
            <div className={s.promptFields}>
              <TextField
                label="Тема"
                placeholder="Например, «Цикл Кребса»"
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  setCopied(false);
                }}
              />
              <TextField
                label="Упражнений"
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
              {copied ? "Запрос скопирован" : "Скопировать запрос"}
            </Button>
          </li>
          <li>
            <p>Вставьте сюда ответ целиком — лишний текст вокруг JSON не помешает.</p>
            <TextArea
              label="Ответ нейросети"
              matter
              rows={5}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
            />
            <Button
              disabled={busy || !pasted.trim()}
              onClick={() => void read(() => backend.readImportText(pasted))}
            >
              Проверить
            </Button>
          </li>
        </ol>
      </section>
      {alert}
      {busy && <p role="status">Читаем…</p>}
    </div>
  );
}
