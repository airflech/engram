import { useEffect, useState } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, Dialog, TextArea, TextField } from "../../design-system/components";
import { ApiError } from "../../lib/api";
import { useBackend } from "../../lib/backend";
import type { Content, DeckId, ExerciseId, ExerciseKind } from "../../lib/bindings";
import { KINDS, kindLabel } from "../../lib/exercise";
import { useShortcut } from "../../lib/useShortcut";
import { useLibrary } from "../library/library";
import { findDeck } from "../library/tree";
import { ContentForm } from "./ContentForm";
import {
  blankContent,
  contentOf,
  issuesByPath,
  switchKind,
  toExercise,
  withoutEmptyRows,
} from "./draft";
import { Preview } from "./Preview";
import { usePictures } from "./pictures";
import { TagInput } from "./TagInput";
import s from "./Editor.module.css";

const PLACED =
  /^(front|back|text|prompt|statement|reference|hint|explanation|options|answers|items|pairs|categories|image|regions)(\[|$)/;

type Load = { status: "loading" } | { status: "ready" } | { status: "missing" };

export interface ExerciseEditorProps {
  deckId: DeckId;
  /** Edit this exercise; omitted to create one. */
  exerciseId?: ExerciseId;
}

/** Create or edit one exercise, with a live preview of what the learner sees. */
export function ExerciseEditor({ deckId, exerciseId }: ExerciseEditorProps) {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const { go } = useNavigation();
  const isNew = exerciseId === undefined;

  const [load, setLoad] = useState<Load>(isNew ? { status: "ready" } : { status: "loading" });
  const [content, setContent] = useState<Content>(() => blankContent("flashcard"));
  const [hint, setHint] = useState("");
  const [explanation, setExplanation] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [known, setKnown] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const pictures = usePictures(setProblem);

  useEffect(() => {
    backend.listTags().then(setKnown, () => setKnown([]));
    if (isNew) return;
    backend.getExercise(exerciseId).then(
      (view) => {
        setContent(contentOf(view.exercise));
        setHint(view.exercise.hint ?? "");
        setExplanation(view.exercise.explanation ?? "");
        setTags(view.tags);
        setLoad({ status: "ready" });
      },
      () => setLoad({ status: "missing" }),
    );
  }, [backend, exerciseId, isNew]);

  const located = state.status === "ready" ? findDeck(state.summary, deckId) : null;
  const backToDeck = () => go({ name: "deck", deckId });

  const save = async (next: "deck" | "another") => {
    if (busy) return;
    const cleaned = withoutEmptyRows(content);
    setContent(cleaned);
    setBusy(true);
    setSaved(false);
    try {
      const exercise = toExercise(cleaned, hint, explanation);
      if (isNew) {
        await backend.addExercise(deckId, exercise, tags);
      } else {
        await backend.updateExercise(exerciseId, exercise);
        await backend.setTags(exerciseId, tags);
      }
      await refresh();
      if (next === "deck") return backToDeck();
      setContent(blankContent(cleaned.kind));
      setHint("");
      setExplanation("");
      setErrors({});
      setProblem(null);
      setSaved(true);
      document.querySelector<HTMLTextAreaElement>("main textarea")?.focus();
    } catch (error) {
      if (error instanceof ApiError && error.kind === "invalid_exercise") {
        setErrors(issuesByPath(error.issues));
        const unplaced = error.issues.filter((i) => !PLACED.test(i.path));
        setProblem(
          [
            "Не сохранено: исправьте отмеченные поля.",
            ...unplaced.map((i) => `${i.path}: ${i.message}`),
          ].join(" "),
        );
      } else if (error instanceof ApiError && error.kind === "not_found") {
        setProblem("Не сохранено: тему или упражнение уже удалили.");
      } else {
        setProblem("Не удалось сохранить. Попробуйте ещё раз.");
      }
    } finally {
      setBusy(false);
    }
  };

  useShortcut("Enter", () => void save("deck"), { mod: true, enabled: load.status === "ready" });

  if (load.status === "loading") return <p role="status">Открываем упражнение…</p>;
  if (load.status === "missing") {
    return (
      <div className={s.editor}>
        <h1 className={s.title}>Упражнения больше нет</h1>
        <Button variant="quiet" onClick={backToDeck}>
          Вернуться к теме
        </Button>
      </div>
    );
  }

  const changeKind = (kind: ExerciseKind) => {
    setContent(switchKind(content, kind));
    setErrors({});
    setProblem(null);
  };

  return (
    <div className={s.layout}>
      <form
        className={s.editor}
        {...pictures.handlers}
        onSubmit={(e) => {
          e.preventDefault();
          void save("deck");
        }}
      >
        <button type="button" className={s.back} onClick={backToDeck}>
          ← {located?.deck.name ?? "Тема"}
        </button>
        <h1 className={s.title}>{isNew ? "Новое упражнение" : kindLabel(content.kind)}</h1>

        {isNew && (
          <fieldset className={s.kinds}>
            <legend className={s.groupLabel}>Тип</legend>
            {KINDS.filter((k) => k.available).map((k) => (
              <label key={k.kind} className={s.kind}>
                <input
                  type="radio"
                  name="kind"
                  value={k.kind}
                  checked={content.kind === k.kind}
                  onChange={() => changeKind(k.kind)}
                />
                <span className={s.kindName}>{k.label}</span>
                <span className={s.kindText}>{k.description}</span>
              </label>
            ))}
          </fieldset>
        )}

        {saved && (
          <p className={s.saved} role="status">
            Сохранено. Можно писать следующее.
          </p>
        )}

        <div className={s.fields}>
          <ContentForm
            content={content}
            onChange={setContent}
            errors={errors}
            upload={pictures.upload}
          />
        </div>

        <details className={s.more} open={Boolean(hint || explanation) || undefined}>
          <summary className={s.moreSummary}>Подсказка и объяснение</summary>
          <div className={s.fields}>
            <TextField
              label="Подсказка"
              value={hint}
              error={errors.hint}
              hint="по запросу"
              onChange={(e) => setHint(e.target.value)}
            />
            <TextArea
              label="Объяснение"
              matter
              value={explanation}
              error={errors.explanation}
              hint="Покажется после ответа. Короткое «почему» помогает запомнить надёжнее."
              onChange={(e) => setExplanation(e.target.value)}
            />
          </div>
        </details>

        <TagInput tags={tags} onChange={setTags} suggestions={known} />

        {problem && (
          <p className={s.problem} role="alert">
            {problem}
          </p>
        )}

        <div className={s.actions}>
          <Button type="submit" shortcut="⌘↵" disabled={busy}>
            Сохранить
          </Button>
          {isNew && (
            <Button variant="graphite" disabled={busy} onClick={() => void save("another")}>
              Сохранить и добавить ещё
            </Button>
          )}
          <Button variant="quiet" onClick={backToDeck}>
            Отмена
          </Button>
          {!isNew && (
            <Button variant="quiet" className={s.delete} onClick={() => setConfirmDelete(true)}>
              Удалить
            </Button>
          )}
        </div>
      </form>

      <Preview content={content} hint={hint} explanation={explanation} />

      {!isNew && (
        <Dialog
          open={confirmDelete}
          title="Удалить упражнение?"
          onClose={() => setConfirmDelete(false)}
          actions={
            <>
              <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
                Отмена
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setConfirmDelete(false);
                  backend
                    .deleteExercise(exerciseId)
                    .then(refresh)
                    .then(backToDeck, () => setProblem("Не удалось удалить. Попробуйте ещё раз."));
                }}
              >
                Удалить
              </Button>
            </>
          }
        >
          <p>История повторений этого упражнения тоже удалится. Это нельзя отменить.</p>
        </Dialog>
      )}
    </div>
  );
}
