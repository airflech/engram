import { useState, type FormEvent } from "react";
import { Button, TextField } from "../../design-system/components";
import type { Stats } from "../../lib/bindings";
import { exercisesWord } from "../today/model";
import {
  cellLabel,
  daysInRow,
  forecastDay,
  forecastText,
  headline,
  recallText,
  weeks,
} from "./model";
import s from "./Stats.module.css";

export interface StatsScreenProps {
  stats: Stats;
  today: Date;
  onMistakes?: () => void;
  /** Saves a new daily goal; rejects with a message to show. */
  onGoal?: (goal: number) => Promise<void>;
}

const MONTH = new Intl.DateTimeFormat("ru-RU", { month: "short" });

export function StatsScreen({ stats, today, onMistakes, onGoal }: StatsScreenProps) {
  const grid = weeks(stats.activity, today);
  const peak = Math.max(1, ...stats.forecast);
  const { goal, maturity } = stats;
  const total = maturity.new + maturity.learning + maturity.young + maturity.mature;
  return (
    <div className={s.stats}>
      <h1 className={s.headline}>{headline(stats)}</h1>
      <p className={s.lead}>
        {goal.streak > 0
          ? `Вы занимаетесь ${daysInRow(goal.streak)}. `
          : "Серия начнётся с первого ответа сегодня. "}
        {stats.longestStreak > goal.streak &&
          `Самая длинная серия — ${daysInRow(stats.longestStreak)}. `}
        {recallText(stats.recall)}
      </p>

      <section className={s.section} aria-labelledby="activity-title">
        <h2 id="activity-title" className={s.title}>
          Следы занятий
        </h2>
        <p className={s.note}>Чем гуще клетка, тем больше вы повторили в тот день.</p>
        <div className={s.heatScroll}>
          <div className={s.months} aria-hidden="true">
            {grid.map((week, i) => {
              const first = week.find((c) => c !== null);
              const label = first && first.date.getDate() <= 7 ? MONTH.format(first.date) : "";
              return <span key={i}>{label}</span>;
            })}
          </div>
          <div className={s.weekdays} aria-hidden="true">
            {["пн", "", "ср", "", "пт", "", ""].map((d, i) => (
              <span key={i}>{d}</span>
            ))}
          </div>
          <ol className={s.heat} aria-label="Ответы по дням за полгода">
            {grid.flat().map((cell, i) =>
              cell ? (
                <li key={i} className={s.cell} data-level={cell.level} title={cellLabel(cell)}>
                  <span className={s.visuallyHidden}>{cellLabel(cell)}</span>
                </li>
              ) : (
                <li key={i} className={s.cell} data-empty="" aria-hidden="true" />
              ),
            )}
          </ol>
        </div>
      </section>

      <section className={s.section} aria-labelledby="forecast-title">
        <h2 id="forecast-title" className={s.title}>
          Что вернётся на повторение
        </h2>
        <p className={s.note}>{forecastText(stats.forecast)}</p>
        <ol className={s.forecast}>
          {stats.forecast.map((n, i) => (
            <li key={i} className={s.day}>
              <span className={s.count}>{n || ""}</span>
              <span
                className={s.bar}
                style={{ height: `${(n / peak) * 100}%` }}
                data-zero={n ? undefined : ""}
              />
              <span className={s.dayName}>{forecastDay(i, today)}</span>
              <span className={s.visuallyHidden}>
                : {n} {exercisesWord(n)}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {total > 0 && (
        <section className={s.section} aria-labelledby="maturity-title">
          <h2 id="maturity-title" className={s.title}>
            Насколько прочно запомнено
          </h2>
          <p className={s.note}>Прочно — держится в памяти три недели и дольше.</p>
          <div className={s.strata} aria-hidden="true">
            {(["mature", "young", "learning", "new"] as const).map((k) =>
              maturity[k] ? <span key={k} data-kind={k} style={{ flexGrow: maturity[k] }} /> : null,
            )}
          </div>
          <dl className={s.legend}>
            {(
              [
                ["mature", "Прочно"],
                ["young", "Держится"],
                ["learning", "Заучивается"],
                ["new", "Не начато"],
              ] as const
            ).map(([k, label]) => (
              <div key={k} data-kind={k}>
                <dt>{label}</dt>
                <dd>{maturity[k]}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className={s.section} aria-labelledby="mistakes-title">
        <h2 id="mistakes-title" className={s.title}>
          Работа над ошибками
        </h2>
        {stats.mistakes > 0 ? (
          <>
            <p className={s.note}>
              За неделю забылось и ещё не вспомнилось: {stats.mistakes}{" "}
              {exercisesWord(stats.mistakes)}.
            </p>
            <Button className={s.action} onClick={onMistakes} disabled={!onMistakes}>
              Разобрать ошибки
            </Button>
          </>
        ) : (
          <p className={s.note}>За неделю ошибок не осталось.</p>
        )}
      </section>

      <GoalForm daily={goal.daily} done={goal.done} {...(onGoal && { onGoal })} />
    </div>
  );
}

function GoalForm({
  daily,
  done,
  onGoal,
}: {
  daily: number;
  done: number;
  onGoal?: (goal: number) => Promise<void>;
}) {
  const [value, setValue] = useState(String(daily));
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = Number(value.trim());
    if (!/^\d+$/.test(value.trim()) || n > 1000) {
      setError("Введите число от 0 до 1000");
      return;
    }
    setError(undefined);
    try {
      await onGoal?.(n);
      setSaved(true);
    } catch {
      setError("Не удалось сохранить цель");
    }
  };
  return (
    <section className={s.section} aria-labelledby="goal-title">
      <h2 id="goal-title" className={s.title}>
        Цель на день
      </h2>
      <p className={s.note}>
        {daily > 0
          ? `Сегодня ${done} из ${daily} ответов. 0 выключает цель.`
          : "Цель выключена. Укажите, сколько ответов в день хотите давать."}
      </p>
      <form className={s.goal} onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label="Ответов в день"
          inputMode="numeric"
          value={value}
          error={error}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
        />
        <Button type="submit" variant="quiet" disabled={!onGoal}>
          Сохранить цель
        </Button>
      </form>
      {saved && (
        <p className={s.note} role="status">
          Цель сохранена
        </p>
      )}
    </section>
  );
}
