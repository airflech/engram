import { Button, Progress } from "../../design-system/components";
import { t } from "../../i18n";
import { useUpdates } from "../../lib/updates";
import s from "./UpdateNotice.module.css";

/** A new version is out: install it on the spot, read about it, or put it off. */
export function UpdateNotice({ onDetails }: { onDetails: () => void }) {
  const { state, postponed, install, postpone } = useUpdates();
  if (!("update" in state) || !state.update || state.update.version === postponed) return null;
  const failed = state.status === "error";
  return (
    <section className={s.notice} aria-labelledby="update-title">
      <div className={s.text} role={failed ? "alert" : "status"}>
        <h2 id="update-title" className={s.title}>
          {t().app.newVersion(state.update.version)}
        </h2>
        <p className={s.lead}>
          {failed
            ? t().settings.installFailed
            : state.status === "installing"
              ? t().settings.installingText
              : t().app.updateLead}
        </p>
      </div>
      {state.status === "installing" ? (
        <div className={s.progress}>
          <Progress
            value={Math.round((state.progress ?? 0) * 100)}
            max={100}
            label={t().settings.downloading}
          />
        </div>
      ) : (
        <div className={s.actions}>
          <Button className={s.install} onClick={() => void install()}>
            {failed ? t().app.updateRetry : t().app.update}
          </Button>
          <Button variant="quiet" className={s.quiet} onClick={onDetails}>
            {t().app.whatsNew}
          </Button>
          <Button variant="quiet" className={s.quiet} onClick={postpone}>
            {t().app.later}
          </Button>
        </div>
      )}
    </section>
  );
}
