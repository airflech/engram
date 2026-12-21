import { useEffect, useState } from "react";
import { Button, Checkbox, Dialog } from "../../design-system/components";
import { t } from "../../i18n";
import { useBackend } from "../../lib/backend";
import type { BatchView, UndoReport, UndoView } from "../../lib/bindings";
import { useLibrary } from "../library/library";
import { when } from "../settings/format";
import s from "../settings/Settings.module.css";
import a from "./Assistant.module.css";
import { clientName, placeName } from "./words";

/** "3 упражнения и 1 тема"; empty when nothing is removed. */
const amount = ({ exercises, topics }: Pick<UndoReport, "exercises" | "topics">) =>
  [exercises > 0 && t().count.exercises(exercises), topics > 0 && t().count.topics(topics)]
    .filter(Boolean)
    .join(t().mcp.and);

const placesOf = (b: BatchView) => b.places.map(placeName).join("; ");

/** What AI programs added, each addition with a way to take it back whole. */
export function Additions() {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const [list, setList] = useState<BatchView[]>([]);
  const [undoing, setUndoing] = useState<{ batch: BatchView; view: UndoView } | null>(null);
  const [everything, setEverything] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ failed: boolean; text: string } | null>(null);

  const summary = state.status === "ready" ? state.summary : null;
  useEffect(() => {
    let live = true;
    backend.mcpBatches().then(
      (found) => live && setList(found),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [backend, summary]);

  const w = t().mcp;
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setStatus(null);
    try {
      await work();
    } catch {
      setStatus({ failed: true, text: w.undoFailed });
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const ask = (batch: BatchView) =>
    attempt(async () => {
      const view = await backend.previewMcpUndo(batch.id);
      setEverything(false);
      setUndoing({ batch, view });
    });

  const undo = (batch: BatchView) =>
    attempt(async () => {
      setUndoing(null);
      const report = await backend.undoMcpBatch(batch.id, everything);
      setStatus({ failed: false, text: w.undone(amount(report)) });
      await refresh();
    });

  if (!list.length && !status) return null;
  const view = undoing?.view;
  const plan = view && (everything ? view.everything : view.untouched);
  const removed = plan && amount(plan);
  return (
    <div className={a.options}>
      <div className={a.part}>
        <h3 className={a.partTitle}>{w.additions}</h3>
        {status && (
          <p className={s.status} role={status.failed ? "alert" : "status"}>
            {status.text}
          </p>
        )}
        {list.length > 0 && (
          <ul className={s.rows} style={{ width: "100%" }} aria-label={w.additions}>
            {list.map((b) => (
              <li key={b.id} className={a.batch}>
                <span className={a.batchPlace}>{placesOf(b)}</span>
                <span className={a.batchMeta}>
                  {clientName(b.client)}, {when(b.createdAt)}, {amount(b)}
                </span>
                <Button
                  variant="quiet"
                  disabled={busy}
                  aria-label={w.undoOf(placesOf(b), when(b.createdAt))}
                  onClick={() => void ask(b)}
                >
                  {w.undo}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Dialog
        open={undoing !== null}
        title={w.undoTitle}
        onClose={() => setUndoing(null)}
        actions={
          <>
            <Button variant="quiet" onClick={() => setUndoing(null)}>
              {t().common.cancel}
            </Button>
            <Button
              variant="danger"
              disabled={!removed}
              onClick={() => undoing && void undo(undoing.batch)}
            >
              {w.undoConfirm}
            </Button>
          </>
        }
      >
        {undoing && view && plan && (
          <div className={a.text}>
            <p>{removed ? w.willRemove(removed) : w.nothingToRemove}</p>
            {undoing.batch.topics > plan.topics && <p>{w.topicsStay}</p>}
            {view.untouched.kept > 0 && (
              <>
                {!everything && <p>{w.willKeep(view.untouched.kept)}</p>}
                <Checkbox checked={everything} onChange={(e) => setEverything(e.target.checked)}>
                  {w.removeKept(view.untouched.kept)}
                </Checkbox>
              </>
            )}
            <p>{t().common.cannotUndo}</p>
          </div>
        )}
      </Dialog>
    </div>
  );
}
