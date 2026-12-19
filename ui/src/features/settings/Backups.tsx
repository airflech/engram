import { useCallback, useEffect, useState } from "react";
import { Button, Dialog } from "../../design-system/components";
import type { Backup } from "../../lib/bindings";
import { useBackend } from "../../lib/backend";
import { useLibrary } from "../library/library";
import { size } from "./format";
import s from "./Settings.module.css";

const WHEN = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

type Status =
  | { type: "idle" }
  | { type: "busy" }
  | { type: "done"; text: string }
  | { type: "error"; text: string };

export function Backups() {
  const backend = useBackend();
  const { refresh } = useLibrary();
  const [list, setList] = useState<Backup[] | null>(null);
  const [status, setStatus] = useState<Status>({ type: "idle" });
  const [restoring, setRestoring] = useState<Backup | null>(null);

  const load = useCallback(
    () =>
      backend
        .listBackups()
        .then(setList, () =>
          setStatus({ type: "error", text: "Не удалось прочитать папку с копиями." }),
        ),
    [backend],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (f: () => Promise<unknown>, done: string, failed: string) => {
    setStatus({ type: "busy" });
    try {
      await f();
      setStatus({ type: "done", text: done });
    } catch {
      setStatus({ type: "error", text: failed });
    }
    await load();
  };

  const busy = status.type === "busy";
  return (
    <section className={s.section} aria-labelledby="backups-title">
      <h2 id="backups-title" className={s.title}>
        Резервные копии
      </h2>
      <p className={s.note}>
        Каждый день при запуске engram сохраняет копию всей библиотеки вместе с картинками и хранит
        последние 14. Восстановление заменяет библиотеку копией; текущее состояние перед этим тоже
        сохраняется.
      </p>
      <Button
        className={s.action}
        variant="quiet"
        disabled={busy}
        onClick={() =>
          void act(() => backend.createBackup(), "Копия сохранена", "Не удалось сохранить копию")
        }
      >
        Сохранить копию сейчас
      </Button>
      {(status.type === "done" || status.type === "error") && (
        <p className={s.status} role={status.type === "error" ? "alert" : "status"}>
          {status.text}
        </p>
      )}
      {list && list.length === 0 && <p className={s.note}>Копий пока нет.</p>}
      {list && list.length > 0 && (
        <ul className={s.rows} aria-label="Сохранённые копии">
          {list.map((b) => (
            <li key={b.name} className={s.row}>
              <span>{WHEN.format(new Date(b.createdAt))}</span>
              <span className={s.muted}>{size(b.bytes)}</span>
              <Button
                variant="quiet"
                disabled={busy}
                aria-label={`Восстановить копию от ${WHEN.format(new Date(b.createdAt))}`}
                onClick={() => setRestoring(b)}
              >
                Восстановить
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={restoring !== null}
        title="Восстановить библиотеку из копии?"
        onClose={() => setRestoring(null)}
        actions={
          <>
            <Button variant="quiet" onClick={() => setRestoring(null)}>
              Отмена
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const b = restoring;
                setRestoring(null);
                if (!b) return;
                void act(
                  async () => {
                    await backend.restoreBackup(b.name);
                    await refresh();
                  },
                  "Библиотека восстановлена",
                  "Не удалось восстановить копию; библиотека не изменилась",
                );
              }}
            >
              Восстановить
            </Button>
          </>
        }
      >
        <p>
          {restoring &&
            `Темы, упражнения и история повторений станут такими, какими были ${WHEN.format(new Date(restoring.createdAt))}. Текущая библиотека сначала сохранится отдельной копией.`}
        </p>
      </Dialog>
    </section>
  );
}
