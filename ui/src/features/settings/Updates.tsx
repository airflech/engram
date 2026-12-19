import { Button, Progress } from "../../design-system/components";
import { useUpdates } from "../../lib/updates";
import s from "./Settings.module.css";
import { t } from "../../i18n";

export function Updates() {
  const { version, state, check, install } = useUpdates();
  const update =
    state.status === "available" || state.status === "installing"
      ? state.update
      : state.status === "error"
        ? state.update
        : undefined;
  return (
    <section className={s.section} aria-labelledby="updates-title">
      <h2 id="updates-title" className={s.title}>
        {t().settings.updates}
      </h2>
      <p className={s.note}>
        {version ? t().settings.installed(version) : ""}
        {t().settings.updatesNote}
      </p>
      {update ? (
        <div className={s.update}>
          <p className={s.updateTitle}>{t().settings.released(update.version)}</p>
          {update.notes && <p className={s.notes}>{update.notes}</p>}
          {state.status === "installing" ? (
            <>
              <Progress
                value={Math.round((state.progress ?? 0) * 100)}
                max={100}
                label={t().settings.downloading}
              />
              <p className={s.note} role="status">
                {state.progress === null
                  ? t().settings.downloadingText
                  : t().settings.installingText}
              </p>
            </>
          ) : (
            <Button className={s.action} onClick={() => void install()}>
              {t().settings.install}
            </Button>
          )}
        </div>
      ) : (
        <Button
          className={s.action}
          variant="quiet"
          disabled={state.status === "checking" || !version}
          onClick={() => void check()}
        >
          {state.status === "checking" ? t().settings.checking : t().settings.check}
        </Button>
      )}
      {state.status === "current" && (
        <p className={s.status} role="status">
          {t().settings.current}
        </p>
      )}
      {state.status === "error" && (
        <p className={s.status} role="alert">
          {state.during === "check" ? t().settings.checkFailed : t().settings.installFailed}
        </p>
      )}
      {!version && <p className={s.note}>{t().settings.desktopOnly}</p>}
    </section>
  );
}
