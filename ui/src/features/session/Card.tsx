import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Button,
  Choice,
  Kbd,
  Matter,
  Occlusion,
  TextArea,
  TextField,
} from "../../design-system/components";
import { useBackend } from "../../lib/backend";
import type {
  Answer,
  AnswerResult,
  Confidence,
  Content,
  IntervalPreview,
  QueueCard,
  Rating,
  Response,
} from "../../lib/bindings";
import { parseCloze } from "../../lib/cloze";
import { inWords, short } from "../../lib/interval";
import { useMediaUrl } from "../../lib/mediaUrl";
import { typing, useShortcut } from "../../lib/useShortcut";
import { ClozeQuestion, OptionsQuestion } from "./Questions";
import { CategorizeQuestion, MatchingQuestion, OrderingQuestion } from "./Structured";
import { AGAIN_WITHIN_MS, itemsOf, mixedOrder, shuffled } from "./session";
import s from "./Session.module.css";
import { t } from "../../i18n";

/** Kinds the learner rates after seeing the answer; the rest are checked. */
const SELF_RATED = new Set<Content["kind"]>(["flashcard", "free_recall", "image_occlusion"]);

const confidenceOptions = () =>
  (["guess", "likely", "sure"] as const).map((value) => ({
    value,
    label: t().session.confidence[value],
  })) satisfies readonly { value: Confidence; label: string }[];

const RATING_ORDER: readonly Rating[] = ["again", "hard", "good", "easy"];
const ratings = () =>
  RATING_ORDER.map((rating) => ({ rating, label: t().session.ratings[rating] }));

function task(content: Content): string {
  const w = t().session.task;
  switch (content.kind) {
    case "flashcard":
      return w.recall;
    case "cloze":
      return parseCloze(content.text).filter((x) => x.type === "gap").length > 1 ? w.gaps : w.gap;
    case "multiple_choice":
      return content.options.filter((o) => o.correct).length > 1 ? w.many : w.one;
    case "true_false":
      return w.trueFalse;
    case "type_in":
      return w.typed;
    case "ordering":
      return w.ordering;
    case "matching":
      return w.matching;
    case "categorize":
      return w.categorize;
    case "image_occlusion":
      return w.occlusion;
    case "free_recall":
      return w.explain;
  }
}

type Phase = "ask" | "busy" | "checked" | "revealed";

export interface CardProps {
  card: QueueCard;
  /** Path to the topic, e.g. "Биохимия › Цикл Кребса". */
  crumb: string;
  now: () => Date;
  /** Save an answer; rejects if it was not saved. */
  onAnswer: (answer: Answer, durationMs: number) => Promise<AnswerResult>;
  onNext: () => void;
}

/** Longer than this nobody thinks over one card: the learner has walked away. */
const LONGEST_MS = 10 * 60_000;

/** One exercise of a session: ask, check or reveal, then the result. */
export function Card({ card, crumb, now, onAnswer, onNext }: CardProps) {
  const backend = useBackend();
  const mediaUrl = useMediaUrl();
  const { exercise: view } = card;
  const ex = view.exercise;
  const content = ex as Content;
  const self = SELF_RATED.has(content.kind);
  const [shownAt] = useState(() => performance.now());

  const [phase, setPhase] = useState<Phase>("ask");
  const [texts, setTexts] = useState<string[]>(() =>
    content.kind === "cloze"
      ? parseCloze(content.text).flatMap((x) => (x.type === "gap" ? [""] : []))
      : [""],
  );
  const [picked, setPicked] = useState<number[]>([]);
  const [truth, setTruth] = useState<boolean | null>(null);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [hint, setHint] = useState(false);
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [intervals, setIntervals] = useState<IntervalPreview[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  // A two-way flashcard is asked from either side; the side is fixed per exercise and day.
  const reversed = useMemo(
    () =>
      content.kind === "flashcard" &&
      content.reversible &&
      shuffled([0, 1], view.id + now().getDate())[0]?.index === 1,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- decided once per showing
    [],
  );
  const order = useMemo(
    () =>
      content.kind === "multiple_choice"
        ? shuffled(content.options, view.id).map((x) => x.index)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- decided once per showing
    [],
  );

  // Pieces of ordering, matching and grouping, mixed once per showing.
  const [sequence, setSequence] = useState<number[]>(() =>
    content.kind === "ordering" ? mixedOrder(content.items.length, view.id) : [],
  );
  const [chosen, setChosen] = useState<(number | null)[]>(() =>
    content.kind === "matching" ? content.pairs.map(() => null) : [],
  );
  const [placement, setPlacement] = useState<(number | null)[]>(() =>
    content.kind === "categorize" ? itemsOf(content.categories).map(() => null) : [],
  );
  const pieces = useMemo(
    () =>
      content.kind === "matching"
        ? mixedOrder(content.pairs.length, view.id)
        : content.kind === "categorize"
          ? mixedOrder(itemsOf(content.categories).length, view.id)
          : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- decided once per showing
    [],
  );

  const elapsed = () => Math.min(LONGEST_MS, Math.round(performance.now() - shownAt));

  const response = (): Response | null => {
    switch (content.kind) {
      case "cloze":
        return { kind: "cloze", answers: texts };
      case "multiple_choice":
        return picked.length ? { kind: "multiple_choice", selected: picked } : null;
      case "true_false":
        return truth === null ? null : { kind: "true_false", answer: truth };
      case "type_in":
        return { kind: "type_in", answer: texts[0] ?? "" };
      case "ordering":
        return { kind: "ordering", order: sequence };
      case "matching":
        return chosen.every((x) => x !== null)
          ? { kind: "matching", chosen: chosen as number[] }
          : null;
      case "categorize":
        return placement.every((x) => x !== null)
          ? { kind: "categorize", placement: placement as number[] }
          : null;
      default:
        return null;
    }
  };

  const check = async (e?: FormEvent) => {
    e?.preventDefault();
    if (phase !== "ask" || self) return;
    const r = response();
    if (!r) {
      setProblem(
        content.kind === "true_false"
          ? t().session.needChoice.trueFalse
          : content.kind === "matching"
            ? t().session.needChoice.matching
            : content.kind === "categorize"
              ? t().session.needChoice.categorize
              : t().session.needChoice.any,
      );
      return;
    }
    setProblem(null);
    setPhase("busy");
    try {
      const res = await onAnswer({ type: "response", response: r, confidence }, elapsed());
      setResult(res);
      setPhase("checked");
    } catch {
      setPhase("ask");
      setProblem(t().session.saveFailed);
    }
  };

  const reveal = () => {
    if (phase !== "ask" || !self) return;
    setPhase("revealed");
    backend.previewIntervals(view.id).then(setIntervals, () => setIntervals([]));
  };

  const rate = async (rating: Rating) => {
    if (phase !== "revealed") return;
    setPhase("busy");
    try {
      await onAnswer({ type: "self_rated", rating }, elapsed());
      onNext();
    } catch {
      setPhase("revealed");
      setProblem(t().session.saveFailed);
    }
  };

  // Number keys pick an option while asking and rate after revealing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
      const t = e.target;
      if (
        t instanceof HTMLTextAreaElement ||
        (t instanceof HTMLInputElement && !["radio", "checkbox"].includes(t.type))
      )
        return;
      const n = Number(e.key) - 1;
      if (phase === "revealed") {
        const r = ratings()[n];
        if (r) void rate(r.rating);
      } else if (phase === "ask" && content.kind === "true_false" && n < 2) {
        setTruth(n === 0);
      } else if (phase === "ask" && content.kind === "multiple_choice") {
        const i = order[n];
        if (i === undefined) return;
        const multiple = content.options.filter((o) => o.correct).length > 1;
        setPicked((p) => (multiple ? (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]) : [i]));
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Each step puts the focus on its next button, so a key held a moment too
  // long would press that one too, even give a rating.
  useEffect(() => {
    const onRepeat = (e: KeyboardEvent) => {
      if (e.repeat && (e.key === "Enter" || e.key === " ") && !typing(e.target)) e.preventDefault();
    };
    window.addEventListener("keydown", onRepeat, true);
    return () => window.removeEventListener("keydown", onRepeat, true);
  }, []);

  useShortcut("Enter", () => (self ? reveal() : void check()), { enabled: phase === "ask" });
  useShortcut(" ", reveal, { enabled: phase === "ask" && self });
  useShortcut("h", () => setHint(true), { enabled: Boolean(ex.hint) && phase === "ask" });

  const checked = phase === "checked";
  const revealed = phase === "revealed" || (phase === "busy" && self);

  return (
    <article className={s.card} aria-labelledby="task">
      <p className={s.crumb}>{crumb}</p>
      <h1 id="task" className={s.task}>
        {task(content)}
      </h1>

      <form className={s.form} onSubmit={check} noValidate>
        {content.kind === "flashcard" && (
          <Matter className={s.question} text={reversed ? content.back : content.front} />
        )}
        {content.kind === "cloze" && (
          <ClozeQuestion text={content.text} values={texts} onChange={setTexts} checked={checked} />
        )}
        {content.kind === "multiple_choice" && (
          <>
            <Matter className={s.question} text={content.prompt} />
            <OptionsQuestion
              options={content.options}
              order={order}
              multiple={content.options.filter((o) => o.correct).length > 1}
              picked={picked}
              onChange={setPicked}
              checked={checked}
            />
          </>
        )}
        {content.kind === "true_false" && (
          <>
            <Matter className={s.question} text={content.statement} />
            <OptionsQuestion
              options={[
                { text: t().common.true, correct: content.answer },
                { text: t().common.false, correct: !content.answer },
              ]}
              order={[0, 1]}
              multiple={false}
              picked={truth === null ? [] : [truth ? 0 : 1]}
              onChange={([i]) => setTruth(i === 0)}
              checked={checked}
            />
          </>
        )}
        {content.kind === "type_in" && (
          <>
            <Matter className={s.question} text={content.prompt} />
            <TextField
              label={t().session.yourAnswer}
              matter
              autoFocus
              autoComplete="off"
              spellCheck={false}
              className={s.typed}
              value={texts[0] ?? ""}
              readOnly={checked}
              hint={checked ? undefined : t().session.enterToCheck}
              onChange={(e) => setTexts([e.target.value])}
            />
          </>
        )}
        {content.kind === "free_recall" && (
          <>
            <Matter className={s.question} text={content.prompt} />
            <TextArea
              label={t().session.yourAnswerOptional}
              matter
              rows={3}
              value={texts[0] ?? ""}
              readOnly={revealed}
              onChange={(e) => setTexts([e.target.value])}
            />
          </>
        )}
        {content.kind === "image_occlusion" && (
          <Occlusion
            src={mediaUrl(content.image)}
            alt={t().occlusion.picture}
            regions={content.regions}
            reveal={revealed}
            className={s.picture}
          />
        )}
        {content.kind === "ordering" && (
          <>
            <Matter className={s.question} text={content.prompt} />
            <OrderingQuestion
              items={content.items}
              order={sequence}
              onChange={setSequence}
              checked={checked}
            />
          </>
        )}
        {content.kind === "matching" && (
          <>
            <Matter className={s.question} text={content.prompt} />
            <MatchingQuestion
              pairs={content.pairs}
              rightOrder={pieces}
              chosen={chosen}
              onChange={setChosen}
              checked={checked}
            />
          </>
        )}
        {content.kind === "categorize" && (
          <>
            <Matter className={s.question} text={content.prompt} />
            <CategorizeQuestion
              categories={content.categories}
              itemOrder={pieces}
              placement={placement}
              onChange={setPlacement}
              checked={checked}
            />
          </>
        )}

        {ex.hint && phase === "ask" && (
          <p className={s.hint}>
            {hint ? (
              <>
                {t().session.hintIs}
                <Matter inline text={ex.hint} />
              </>
            ) : (
              <button type="button" className={s.hintButton} onClick={() => setHint(true)}>
                {t().common.hint} <Kbd>H</Kbd>
              </button>
            )}
          </p>
        )}

        {!self && phase !== "checked" && (
          <div className={s.confidence}>
            <Choice
              label={t().session.howSure}
              options={confidenceOptions()}
              value={confidence}
              onChange={setConfidence}
            />
          </div>
        )}

        {problem && (
          <p className={s.problem} role="alert">
            {problem}
          </p>
        )}

        {phase === "ask" || (phase === "busy" && !self) ? (
          self ? (
            <Button className={s.primary} shortcut={t().session.space} autoFocus onClick={reveal}>
              {t().session.reveal}
            </Button>
          ) : (
            <Button
              type="submit"
              className={s.primary}
              shortcut="Enter"
              disabled={phase === "busy"}
            >
              {t().common.check}
            </Button>
          )
        ) : null}
      </form>

      {checked && result && (
        <Feedback
          content={content}
          result={result}
          explanation={ex.explanation}
          now={now}
          onNext={onNext}
        />
      )}

      {revealed && (
        <section className={s.feedback} data-revealed aria-label={t().session.answer}>
          <Revealed content={content} reversed={reversed} />
          {ex.explanation && <Matter className={s.explanation} text={ex.explanation} />}
          <div className={s.ratings} role="group" aria-label={t().session.howWell}>
            {ratings().map((r, i) => {
              const seconds = intervals.find((x) => x.rating === r.rating)?.seconds;
              return (
                <button
                  key={r.rating}
                  type="button"
                  className={s.rating}
                  data-rating={r.rating}
                  disabled={phase === "busy"}
                  autoFocus={r.rating === "good"}
                  onClick={() => void rate(r.rating)}
                >
                  <span className={s.ratingLabel}>{r.label}</span>
                  <span className={s.ratingMeta}>
                    <Kbd>{i + 1}</Kbd>
                    {seconds !== undefined && <span>{short(seconds)}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </article>
  );
}

function Feedback({
  content,
  result,
  explanation,
  now,
  onNext,
}: {
  content: Content;
  result: AnswerResult;
  explanation: string | null | undefined;
  now: () => Date;
  onNext: () => void;
}) {
  const outcome = result.outcome;
  const verdict = outcome?.verdict ?? "correct";
  const wait = new Date(result.nextDue).getTime() - now().getTime();
  const parts =
    outcome && outcome.total > 1 ? t().session.partly(outcome.correct, outcome.total) : "";
  return (
    <section className={s.feedback} aria-label={t().session.result}>
      <div>
        <p className={s.verdict} data-verdict={verdict} role="status">
          {t().session.verdict[verdict]}
          {parts}
        </p>
        {content.kind === "type_in" && verdict !== "correct" && (
          <p className={s.expected}>
            {verdict === "almost_correct" ? t().session.acceptedSpelling : t().session.rightAnswer}
            <Matter inline text={content.answers[0] ?? ""} />
          </p>
        )}
        {explanation && <Matter className={s.explanation} text={explanation} />}
        <p className={s.when}>
          {wait < AGAIN_WITHIN_MS ? t().session.comesBack : t().session.next(inWords(wait / 1000))}
        </p>
      </div>
      <Button variant="graphite" shortcut="Enter" autoFocus onClick={onNext}>
        {t().session.continue}
      </Button>
    </section>
  );
}

function Revealed({ content, reversed }: { content: Content; reversed: boolean }) {
  switch (content.kind) {
    case "flashcard":
      return <Matter className={s.answer} text={reversed ? content.front : content.back} />;
    case "free_recall":
      return (
        <div>
          <p className={s.answerLabel}>{t().session.model}</p>
          <Matter className={s.answer} text={content.reference} />
        </div>
      );
    default:
      return null;
  }
}
