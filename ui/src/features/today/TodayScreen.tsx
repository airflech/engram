import { useEffect, useMemo, useState } from "react";
import { Button, Print, Progress, Trace } from "../../design-system/components";
import { inkStyle } from "../../design-system/ink";
import { useShortcut } from "../../lib/useShortcut";
import type { LibraryStroke } from "../library/print";
import { PortionPicker } from "./PortionPicker";
import { formatDay, goalText, headline, overdueText, streakText, type TodaySummary } from "./model";
import s from "./TodayScreen.module.css";
import { t } from "../../i18n";

export interface TodayScreenProps {
  today: TodaySummary;
  /** Omitted until study sessions exist; the button is then disabled. */
  onStart?: () => void;
  /** Start one more portion after today's is finished. */
  onMore?: () => void;
  onPortion?: (minutes: number) => Promise<void>;
  onMistakes?: () => void;
  onWaiting?: () => void;
  onTopic?: (deckId: number) => void;
  /** Text of an exercise, to name the line under the pointer. */
  describe?: (exerciseId: number) => Promise<string>;
}

export function TodayScreen({
  today,
  onStart,
  onMore,
  onPortion,
  onMistakes,
  onWaiting,
  onTopic,
  describe,
}: TodayScreenProps) {
  const { goal, portion } = today;
  const nothingDue = today.dueCount === 0;
  useShortcut("Enter", () => onStart?.(), { enabled: Boolean(onStart) && !nothingDue });
  return (
    <div className={s.today}>
      <div className={s.hero} data-print={today.print.length > 0 ? "" : undefined}>
        <div>
          <p className={s.date}>{formatDay(today.date)}</p>
          <h1 className={s.headline}>
            {portion.more > 0 ? t().today.portion.done : headline(today.dueCount, today.minutes)}
          </h1>
          {portion.more > 0 ? (
            <>
              <p className={s.note}>{t().today.portion.doneNote}</p>
              <Button variant="quiet" className={s.start} onClick={onMore} disabled={!onMore}>
                {t().today.portion.more(portion.more, portion.moreMinutes)}
              </Button>
            </>
          ) : nothingDue ? (
            <p className={s.note}>{t().today.nothingDue}</p>
          ) : (
            <>
              <Button className={s.start} shortcut="Enter" onClick={onStart} disabled={!onStart}>
                {t().today.start}
              </Button>
              {!portion.behind && <p className={s.note}>{t().today.order}</p>}
            </>
          )}
          {portion.choosable && (
            <PortionPicker
              portion={portion}
              today={today.date}
              {...(onPortion && { onChange: onPortion })}
            />
          )}

          {(goal.daily > 0 || goal.streak > 0) && (
            <div className={s.goal}>
              {goal.daily > 0 && (
                <>
                  <Progress value={goal.done} max={goal.daily} label={t().today.goal} />
                  <p className={s.goalText}>{goalText(goal)}</p>
                </>
              )}
              {goal.streak > 0 && <p className={s.streak}>{streakText(goal.streak)}</p>}
            </div>
          )}
        </div>
        {today.print.length > 0 && (
          <LibraryPrint
            strokes={today.print}
            recall={today.recall}
            {...(onTopic && { onTopic })}
            {...(describe && { describe })}
          />
        )}
      </div>

      {today.waiting.batches > 0 && (
        <section className={s.mistakes} aria-labelledby="waiting-title">
          <h2 id="waiting-title" className={s.sectionTitle}>
            {t().waiting.title}
          </h2>
          <p className={s.lead}>{t().waiting.notice(today.waiting.exercises)}</p>
          <Button
            variant="quiet"
            className={s.mistakesButton}
            onClick={onWaiting}
            disabled={!onWaiting}
          >
            {t().waiting.look}
          </Button>
        </section>
      )}
      {today.fading.length > 0 && (
        <section className={s.fading} aria-labelledby="fading-title">
          <h2 id="fading-title" className={s.sectionTitle}>
            {t().today.fading}
          </h2>
          <p className={s.lead}>{t().today.fadingLead}</p>
          <ul className={s.rows}>
            {today.fading.map((e) => (
              <li key={e.id} className={s.row} style={inkStyle(e.ink)}>
                <div>
                  <p className={s.prompt}>{e.prompt}</p>
                  <p className={s.path}>{e.path.join(t().common.path)}</p>
                </div>
                <Trace retention={e.retention} />
                <p className={s.when}>{overdueText(e.overdueDays)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {today.mistakes > 0 && (
        <section className={s.mistakes} aria-labelledby="mistakes-title">
          <h2 id="mistakes-title" className={s.sectionTitle}>
            {t().today.mistakes}
          </h2>
          <p className={s.lead}>{t().today.mistakesText(today.mistakes)}</p>
          <Button
            variant="quiet"
            className={s.mistakesButton}
            onClick={onMistakes}
            disabled={!onMistakes}
          >
            {t().today.fixMistakes}
          </Button>
        </section>
      )}
    </div>
  );
}

/** Only the first look of a run draws the print line by line. */
let drawn = false;

function LibraryPrint({
  strokes,
  recall,
  onTopic,
  describe,
}: {
  strokes: LibraryStroke[];
  recall: number | null;
  onTopic?: (deckId: number) => void;
  describe?: (exerciseId: number) => Promise<string>;
}) {
  const [grow] = useState(() => !drawn);
  const [at, setAt] = useState<number | null>(null);
  const [text, setText] = useState<{ id: number; text: string } | null>(null);
  useEffect(() => {
    drawn = true;
  }, []);

  const stroke = at === null ? undefined : strokes[at];
  const only = stroke?.ids.length === 1 ? stroke.ids[0] : undefined;
  useEffect(() => {
    if (only === undefined || !describe) return;
    let live = true;
    describe(only).then(
      (found) => live && setText({ id: only, text: found }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [only, describe]);

  const percent = (r: number) => Math.round(r * 100);
  const total = useMemo(() => strokes.reduce((n, x) => n + x.ids.length, 0), [strokes]);
  return (
    <figure className={s.print}>
      <Print
        strokes={strokes}
        label={t().print.label(total, recall === null ? null : percent(recall))}
        grow={grow}
        className={s.lines}
        onPoint={setAt}
        {...(onTopic && {
          onPick: (i: number) => {
            const picked = strokes[i];
            if (picked) onTopic(picked.deckId);
          },
        })}
      />
      <figcaption className={s.caption}>
        {stroke ? (
          <>
            <span className={s.captionText}>
              {only === undefined
                ? t().count.exercises(stroke.ids.length)
                : text?.id === only
                  ? text.text
                  : "\u00a0"}
            </span>
            {stroke.topic},{" "}
            {stroke.retention === null
              ? t().print.fresh
              : t().print.recall(percent(stroke.retention))}
          </>
        ) : (
          t().print.about
        )}
      </figcaption>
    </figure>
  );
}

/** First launch: nothing to review yet. */
export interface TodayEmptyProps {
  date: Date;
  /** Omitted until topic editing exists; the button is then disabled. */
  onCreate?: () => void;
  onImport?: () => void;
}

export function TodayEmpty({ date, onCreate, onImport }: TodayEmptyProps) {
  return (
    <div className={s.today}>
      <p className={s.date}>{formatDay(date)}</p>
      <h1 className={s.headline}>{t().today.emptyTitle}</h1>
      <p className={s.lead}>{t().today.emptyLead}</p>
      <div className={s.actions}>
        <Button onClick={onCreate} disabled={!onCreate}>
          {t().today.createTopic}
        </Button>
        <Button variant="quiet" onClick={onImport} disabled={!onImport}>
          {t().today.importPack}
        </Button>
      </div>
    </div>
  );
}
