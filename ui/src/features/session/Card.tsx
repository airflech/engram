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
import { useShortcut } from "../../lib/useShortcut";
import { ClozeQuestion, OptionsQuestion } from "./Questions";
import { AGAIN_WITHIN_MS, shuffled } from "./session";
import s from "./Session.module.css";

/** Kinds the learner rates after seeing the answer. Ordering, matching and grouping are rated this way until they get their own fields. */
const SELF_RATED = new Set<Content["kind"]>([
  "flashcard",
  "free_recall",
  "image_occlusion",
  "ordering",
  "matching",
  "categorize",
]);
const NOT_YET = new Set<Content["kind"]>(["ordering", "matching", "categorize"]);

const CONFIDENCE = [
  { value: "guess", label: "Угадываю" },
  { value: "likely", label: "Скорее знаю" },
  { value: "sure", label: "Точно знаю" },
] as const satisfies readonly { value: Confidence; label: string }[];

const RATINGS: { rating: Rating; label: string }[] = [
  { rating: "again", label: "Не вспомнил" },
  { rating: "hard", label: "С трудом" },
  { rating: "good", label: "Вспомнил" },
  { rating: "easy", label: "Легко" },
];

function task(content: Content): string {
  switch (content.kind) {
    case "flashcard":
      return "Вспомните ответ";
    case "cloze":
      return parseCloze(content.text).filter((x) => x.type === "gap").length > 1
        ? "Вставьте пропуски"
        : "Вставьте пропуск";
    case "multiple_choice":
      return content.options.filter((o) => o.correct).length > 1
        ? "Отметьте все верные ответы"
        : "Выберите верный ответ";
    case "true_false":
      return "Верно или неверно?";
    case "type_in":
      return "Введите ответ";
    case "ordering":
      return "Вспомните порядок";
    case "matching":
      return "Вспомните пары";
    case "categorize":
      return "Вспомните, что к какой группе относится";
    case "image_occlusion":
      return "Назовите части под номерами";
    case "free_recall":
      return "Объясните своими словами";
  }
}

type Phase = "ask" | "busy" | "checked" | "revealed";

export interface CardProps {
  card: QueueCard;
  /** Path to the topic, e.g. "Биохимия › Цикл Кребса". */
  crumb: string;
  now: () => Date;
  onAnswered: (result: AnswerResult, durationMs: number) => void;
  onNext: () => void;
}

/** One exercise of a session: ask, check or reveal, then the result. */
export function Card({ card, crumb, now, onAnswered, onNext }: CardProps) {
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

  const elapsed = () => Math.round(performance.now() - shownAt);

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
      default:
        return null;
    }
  };

  const check = async (e?: FormEvent) => {
    e?.preventDefault();
    if (phase !== "ask" || self) return;
    const r = response();
    if (!r) {
      setProblem(content.kind === "true_false" ? "Выберите: верно или неверно" : "Выберите ответ");
      return;
    }
    setProblem(null);
    setPhase("busy");
    const ms = elapsed();
    try {
      const res = await backend.answer(view.id, { type: "response", response: r, confidence }, ms);
      setResult(res);
      setPhase("checked");
      onAnswered(res, ms);
    } catch {
      setPhase("ask");
      setProblem("Не удалось сохранить ответ. Попробуйте ещё раз.");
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
    const ms = elapsed();
    try {
      const res = await backend.answer(view.id, { type: "self_rated", rating }, ms);
      onAnswered(res, ms);
      onNext();
    } catch {
      setPhase("revealed");
      setProblem("Не удалось сохранить ответ. Попробуйте ещё раз.");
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
        const r = RATINGS[n];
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
                { text: "Верно", correct: content.answer },
                { text: "Неверно", correct: !content.answer },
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
              label="Ваш ответ"
              matter
              autoFocus
              autoComplete="off"
              spellCheck={false}
              className={s.typed}
              value={texts[0] ?? ""}
              readOnly={checked}
              hint={checked ? undefined : "Enter — проверить"}
              onChange={(e) => setTexts([e.target.value])}
            />
          </>
        )}
        {content.kind === "free_recall" && (
          <>
            <Matter className={s.question} text={content.prompt} />
            <TextArea
              label="Ваш ответ, если хотите записать"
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
            alt="Схема"
            regions={content.regions}
            reveal={revealed}
            className={s.picture}
          />
        )}
        {NOT_YET.has(content.kind) && "prompt" in content && (
          <>
            <Matter className={s.question} text={content.prompt} />
            {!revealed && <Jumbled content={content} seed={view.id} />}
          </>
        )}

        {ex.hint && phase === "ask" && (
          <p className={s.hint}>
            {hint ? (
              <>
                Подсказка: <Matter inline text={ex.hint} />
              </>
            ) : (
              <button type="button" className={s.hintButton} onClick={() => setHint(true)}>
                Подсказка <Kbd>H</Kbd>
              </button>
            )}
          </p>
        )}

        {!self && phase !== "checked" && (
          <div className={s.confidence}>
            <Choice
              label="Насколько уверены?"
              options={CONFIDENCE}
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
            <Button className={s.primary} shortcut="Пробел" autoFocus onClick={reveal}>
              Показать ответ
            </Button>
          ) : (
            <Button
              type="submit"
              className={s.primary}
              shortcut="Enter"
              disabled={phase === "busy"}
            >
              Проверить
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
        <section className={s.feedback} aria-label="Ответ">
          <Revealed content={content} reversed={reversed} />
          {ex.explanation && <Matter className={s.explanation} text={ex.explanation} />}
          {NOT_YET.has(content.kind) && (
            <p className={s.note}>
              Отдельная проверка для этого типа появится позже. Пока оцените себя сами.
            </p>
          )}
          <div className={s.ratings} role="group" aria-label="Как вспомнилось?">
            {RATINGS.map((r, i) => {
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

const VERDICT = { correct: "Верно", almost_correct: "Почти верно", incorrect: "Неверно" } as const;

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
    outcome && outcome.total > 1 ? `, верно ${outcome.correct} из ${outcome.total}` : "";
  return (
    <section className={s.feedback} aria-label="Результат">
      <div>
        <p className={s.verdict} data-verdict={verdict} role="status">
          {VERDICT[verdict]}
          {parts}
        </p>
        {content.kind === "type_in" && verdict !== "correct" && (
          <p className={s.expected}>
            {verdict === "almost_correct"
              ? "Засчитано, но правильно пишется: "
              : "Правильный ответ: "}
            <Matter inline text={content.answers[0] ?? ""} />
          </p>
        )}
        {explanation && <Matter className={s.explanation} text={explanation} />}
        <p className={s.when}>
          {wait < AGAIN_WITHIN_MS
            ? "Вернётся через несколько минут, в этой же сессии."
            : `Следующий раз — через ${inWords(wait / 1000)}.`}
        </p>
      </div>
      <Button variant="graphite" shortcut="Enter" autoFocus onClick={onNext}>
        Дальше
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
          <p className={s.answerLabel}>Образец ответа</p>
          <Matter className={s.answer} text={content.reference} />
        </div>
      );
    case "ordering":
      return (
        <ol className={s.answerList}>
          {content.items.map((x, i) => (
            <li key={i}>
              <Matter inline text={x} />
            </li>
          ))}
        </ol>
      );
    case "matching":
      return (
        <ul className={s.answerList}>
          {content.pairs.map((p, i) => (
            <li key={i}>
              <Matter inline text={p.left} /> — <Matter inline text={p.right} />
            </li>
          ))}
        </ul>
      );
    case "categorize":
      return (
        <ul className={s.answerList}>
          {content.categories.map((c, i) => (
            <li key={i}>
              <strong>{c.name}:</strong> {c.items.join(", ")}
            </li>
          ))}
        </ul>
      );
    default:
      return null;
  }
}

/** The pieces to put in order, pair up or group, mixed up, so there is something to recall from. */
function Jumbled({ content, seed }: { content: Content; seed: number }) {
  const pieces =
    content.kind === "ordering"
      ? content.items
      : content.kind === "matching"
        ? content.pairs.map((p) => p.left)
        : content.kind === "categorize"
          ? content.categories.flatMap((c) => c.items)
          : [];
  return (
    <div className={s.jumbled}>
      {content.kind === "matching" && <p className={s.answerLabel}>Что с чем связано:</p>}
      {content.kind === "categorize" && (
        <p className={s.answerLabel}>Группы: {content.categories.map((c) => c.name).join(", ")}</p>
      )}
      <ul className={s.pieces}>
        {shuffled(pieces, seed).map(({ item, index }) => (
          <li key={index}>
            <Matter inline text={item} />
          </li>
        ))}
      </ul>
    </div>
  );
}
