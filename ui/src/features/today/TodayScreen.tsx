import { Button } from "../../design-system/components";
import { useShortcut } from "../../lib/useShortcut";
import { Trace } from "../../design-system/components";
import { formatDay, headline, overdueText, type TodaySummary } from "./model";
import s from "./TodayScreen.module.css";

export interface TodayScreenProps {
  today: TodaySummary;
  /** Omitted until study sessions exist; the button is then disabled. */
  onStart?: () => void;
}

export function TodayScreen({ today, onStart }: TodayScreenProps) {
  const nothingDue = today.dueCount === 0;
  useShortcut("Enter", () => onStart?.(), { enabled: Boolean(onStart) && !nothingDue });
  return (
    <div className={s.today}>
      <p className={s.date}>{formatDay(today.date)}</p>
      <h1 className={s.headline}>{headline(today.dueCount, today.minutes)}</h1>
      {nothingDue ? (
        <p className={s.note}>
          Следующие упражнения появятся завтра. Можно добавить новый материал.
        </p>
      ) : (
        <>
          <Button className={s.start} shortcut="Enter" onClick={onStart} disabled={!onStart}>
            Начать повторение
          </Button>
          <p className={s.note}>Сначала то, что вот-вот забудется. Темы перемешаны.</p>
        </>
      )}

      {today.fading.length > 0 && (
        <section className={s.fading} aria-labelledby="fading-title">
          <h2 id="fading-title" className={s.sectionTitle}>
            Бледнеет быстрее всего
          </h2>
          <p className={s.lead}>Эти упражнения вы вспомните с вероятностью меньше 70%.</p>
          <ul className={s.rows}>
            {today.fading.map((e) => (
              <li key={e.id} className={s.row}>
                <div>
                  <p className={s.prompt}>{e.prompt}</p>
                  <p className={s.path}>{e.path.join(" › ")}</p>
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
      <h1 className={s.headline}>Начните с материала, который нужно запомнить</h1>
      <p className={s.lead}>
        Создайте тему и добавьте упражнения или импортируйте готовый пакет, например сгенерированный
        ИИ по вашему конспекту.
      </p>
      <div className={s.actions}>
        <Button onClick={onCreate} disabled={!onCreate}>
          Создать тему
        </Button>
        <Button variant="quiet" onClick={onImport} disabled={!onImport}>
          Импортировать пакет
        </Button>
      </div>
    </div>
  );
}
