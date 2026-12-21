import { useEffect, useState } from "react";
import { useNavigation, useUnsavedGuard } from "../../app/navigation";
import { Button, Dialog, TextArea, TextField } from "../../design-system/components";
import { ApiError } from "../../lib/api";
import { useBackend } from "../../lib/backend";
import type { Content, DeckId, ExerciseId, ExerciseKind } from "../../lib/bindings";
import { KINDS, kindLabel } from "../../lib/exercise";
import { withMod } from "../../lib/keys";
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
import { t } from "../../i18n";

const PLACED =
  /^(front|back|text|prompt|statement|reference|hint|explanation|options|answers|items|pairs|categories|image|regions)(\[|$)/;

/** What is already saved; `content: null` is a blank exercise of any kind. */
interface Saved {
  content: Content | null;
  hint: string;
  explanation: string;
  tags: string[];
}

const BLANK: Saved = { content: null, hint: "", explanation: "", tags: [] };

/** Rows added but left empty are not work to lose. */
const same = (a: Saved, b: Saved, kind: ExerciseKind) => {
  const key = (x: Saved) =>
    JSON.stringify([
      withoutEmptyRows(x.content ?? blankContent(kind)),
      x.hint,
      x.explanation,
      x.tags,
    ]);
  return key(a) === key(b);
};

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
  const [stored, setStored] = useState<Saved>(BLANK);
  const unsaved =
    load.status === "ready" && !same({ content, hint, explanation, tags }, stored, content.kind);
  const leaving = useUnsavedGuard(unsaved);
  const pictures = usePictures(setProblem);

  useEffect(() => {
    backend.listTags().then(setKnown, () => setKnown([]));
    if (isNew) return;
    backend.getExercise(exerciseId).then(
      (view) => {
        const opened = {
          content: contentOf(view.exercise),
          hint: view.exercise.hint ?? "",
          explanation: view.exercise.explanation ?? "",
          tags: view.tags,
        };
        setContent(opened.content);
        setHint(opened.hint);
        setExplanation(opened.explanation);
        setTags(opened.tags);
        setStored(opened);
        setLoad({ status: "ready" });
      },
      () => setLoad({ status: "missing" }),
    );
  }, [backend, exerciseId, isNew]);

  const located = state.status === "ready" ? findDeck(state.summary, deckId) : null;
  const backToDeck = () => go({ name: "deck", deckId });
  /** Nothing is left to lose: it was saved or deleted. */
  const finish = () => go({ name: "deck", deckId }, { discard: true });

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
      if (next === "deck") return finish();
      setStored({ ...BLANK, tags });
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
          [t().editor.notSavedFields, ...unplaced.map((i) => `${i.path}: ${i.message}`)].join(" "),
        );
      } else if (error instanceof ApiError && error.kind === "not_found") {
        setProblem(t().editor.notSavedGone);
      } else {
        setProblem(t().editor.saveFailed);
      }
    } finally {
      setBusy(false);
    }
  };

  useShortcut("Enter", () => void save("deck"), { mod: true, enabled: load.status === "ready" });

  if (load.status === "loading") return <p role="status">{t().editor.opening}</p>;
  if (load.status === "missing") {
    return (
      <div className={s.editor}>
        <h1 className={s.title}>{t().editor.goneTitle}</h1>
        <Button variant="quiet" onClick={backToDeck}>
          {t().editor.backToTopic}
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
          ← {located?.deck.name ?? t().editor.topic}
        </button>
        <h1 className={s.title}>{isNew ? t().editor.newTitle : kindLabel(content.kind)}</h1>

        {isNew && (
          <fieldset className={s.kinds}>
            <legend className={s.groupLabel}>{t().editor.kind}</legend>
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
            {t().editor.savedNext}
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
          <summary className={s.moreSummary}>{t().editor.more}</summary>
          <div className={s.fields}>
            <TextField
              label={t().editor.hint}
              value={hint}
              error={errors.hint}
              hint={t().editor.onRequest}
              onChange={(e) => setHint(e.target.value)}
            />
            <TextArea
              label={t().editor.explanation}
              matter
              value={explanation}
              error={errors.explanation}
              hint={t().editor.explanationHint}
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
          <Button type="submit" shortcut={withMod("Enter")} disabled={busy}>
            {t().common.save}
          </Button>
          {isNew && (
            <Button variant="graphite" disabled={busy} onClick={() => void save("another")}>
              {t().editor.saveAndNext}
            </Button>
          )}
          <Button variant="quiet" onClick={backToDeck}>
            {t().common.cancel}
          </Button>
          {!isNew && (
            <Button variant="quiet" className={s.delete} onClick={() => setConfirmDelete(true)}>
              {t().common.delete}
            </Button>
          )}
        </div>
      </form>

      <Preview content={content} hint={hint} explanation={explanation} />

      <Dialog
        open={leaving.asking}
        title={t().editor.leaveTitle}
        onClose={leaving.stay}
        actions={
          <>
            {/* First, so the dialog opens with the focus here and Enter loses nothing. */}
            <Button variant="quiet" onClick={leaving.stay}>
              {t().editor.stay}
            </Button>
            <Button variant="danger" onClick={leaving.leave}>
              {t().editor.leave}
            </Button>
          </>
        }
      >
        <p>{t().editor.leaveText}</p>
      </Dialog>

      {!isNew && (
        <Dialog
          open={confirmDelete}
          title={t().editor.deleteTitle}
          onClose={() => setConfirmDelete(false)}
          actions={
            <>
              <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
                {t().common.cancel}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setConfirmDelete(false);
                  backend
                    .deleteExercise(exerciseId)
                    .then(refresh)
                    .then(finish, () => setProblem(t().editor.deleteFailed));
                }}
              >
                {t().common.delete}
              </Button>
            </>
          }
        >
          <p>{t().editor.deleteText}</p>
        </Dialog>
      )}
    </div>
  );
}
