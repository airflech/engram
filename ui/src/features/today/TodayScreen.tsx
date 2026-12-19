import { Button, Progress } from "../../design-system/components";
import { useShortcut } from "../../lib/useShortcut";
import { Trace } from "../../design-system/components";
import { formatDay, goalText, headline, overdueText, streakText, type TodaySummary } from "./model";
import s from "./TodayScreen.module.css";
import { t } from "../../i18n";

export interface TodayScreenProps {
  today: TodaySummary;
  /** Omitted until study sessions exist; the button is then disabled. */
  onStart?: () => void;
  onMistakes?: () => void;
}

export function TodayScreen({ today, onStart, onMistakes }: TodayScreenProps) {
  const { goal } = today;
  const nothingDue = today.dueCount === 0;
  useShortcut("Enter", () => onStart?.(), { enabled: Boolean(onStart) && !nothingDue });
  return (
    <div className={s.today}>
      <p className={s.date}>{formatDay(today.date)}</p>
      <h1 className={s.headline}>{headline(today.dueCount, today.minutes)}</h1>
      {nothingDue ? (
        <p className={s.note}>{t().today.nothingDue}</p>
      ) : (
        <>
          <Button className={s.start} shortcut="Enter" onClick={onStart} disabled={!onStart}>
            {t().today.start}
          </Button>
          <p className={s.note}>{t().today.order}</p>
        </>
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

      {today.fading.length > 0 && (
        <section className={s.fading} aria-labelledby="fading-title">
          <h2 id="fading-title" className={s.sectionTitle}>
            {t().today.fading}
          </h2>
          <p className={s.lead}>{t().today.fadingLead}</p>
          <ul className={s.rows}>
            {today.fading.map((e) => (
              <li key={e.id} className={s.row}>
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
    </div>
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
