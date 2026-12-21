import { useState } from "react";
import { Choice } from "../../design-system/components";
import { t } from "../../i18n";
import type { Portion } from "../../lib/bindings";
import { catchUpText } from "./model";
import s from "./TodayScreen.module.css";

export interface PortionPickerProps {
  portion: Portion;
  today: Date;
  /** Saves the choice; rejects when it could not. */
  onChange?: (minutes: number) => Promise<void>;
}

/** How long to study today, and after a break where that leads. */
export function PortionPicker({ portion, today, onChange }: PortionPickerProps) {
  const [failed, setFailed] = useState(false);
  const w = t().today.portion;
  const total = portion.waiting;
  return (
    <div className={s.portion}>
      <Choice
        label={w.label}
        options={[...portion.choices.map((c) => c.minutes), 0].map((minutes) => ({
          value: String(minutes),
          label: minutes === 0 ? w.all : w.minutes(minutes),
        }))}
        value={String(portion.minutes)}
        onChange={(value) => {
          setFailed(false);
          onChange?.(Number(value)).catch(() => setFailed(true));
        }}
      />
      {failed && (
        <p className={s.problem} role="alert">
          {t().errors.saveFailed}
        </p>
      )}
      <div aria-live="polite">
        {portion.behind ? (
          <>
            <p className={s.catchUp}>{catchUpText(portion, today)}</p>
            <p className={s.note}>{w.backlog(total, portion.recall ?? 0)}</p>
          </>
        ) : (
          total > 0 && <p className={s.note}>{w.waiting(total)}</p>
        )}
      </div>
    </div>
  );
}
