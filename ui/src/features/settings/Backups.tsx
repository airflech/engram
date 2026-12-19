import { useCallback, useEffect, useState } from "react";
import { Button, Dialog } from "../../design-system/components";
import type { Backup } from "../../lib/bindings";
import { useBackend } from "../../lib/backend";
import { useLibrary } from "../library/library";
import { size } from "./format";
import s from "./Settings.module.css";
import { t } from "../../i18n";

const when = (iso: string) =>
  new Intl.DateTimeFormat(t().tag, {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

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
        .then(setList, () => setStatus({ type: "error", text: t().settings.listFailed })),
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
        {t().settings.backups}
      </h2>
      <p className={s.note}>{t().settings.backupsNote}</p>
      <Button
        className={s.action}
        variant="quiet"
        disabled={busy}
        onClick={() =>
          void act(
            () => backend.createBackup(),
            t().settings.backupSaved,
            t().settings.backupFailed,
          )
        }
      >
        {t().settings.backupNow}
      </Button>
      {(status.type === "done" || status.type === "error") && (
        <p className={s.status} role={status.type === "error" ? "alert" : "status"}>
          {status.text}
        </p>
      )}
      {list && list.length === 0 && <p className={s.note}>{t().settings.noBackups}</p>}
      {list && list.length > 0 && (
        <ul className={s.rows} aria-label={t().settings.savedList}>
          {list.map((b) => (
            <li key={b.name} className={s.row}>
              <span>{when(b.createdAt)}</span>
              <span className={s.muted}>{size(b.bytes)}</span>
              <Button
                variant="quiet"
                disabled={busy}
                aria-label={t().settings.restoreFrom(when(b.createdAt))}
                onClick={() => setRestoring(b)}
              >
                {t().settings.restore}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={restoring !== null}
        title={t().settings.restoreTitle}
        onClose={() => setRestoring(null)}
        actions={
          <>
            <Button variant="quiet" onClick={() => setRestoring(null)}>
              {t().common.cancel}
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
                  t().settings.restored,
                  t().settings.restoreFailed,
                );
              }}
            >
              {t().settings.restore}
            </Button>
          </>
        }
      >
        <p>{restoring && t().settings.restoreText(when(restoring.createdAt))}</p>
      </Dialog>
    </section>
  );
}
