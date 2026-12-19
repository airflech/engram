import { Button, Progress } from "../../design-system/components";
import { useUpdates } from "../../lib/updates";
import s from "./Settings.module.css";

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
        Обновления
      </h2>
      <p className={s.note}>
        {version ? `Установлена версия ${version}. ` : ""}
        engram проверяет обновления при запуске и ставит их только с вашего согласия. Каждое
        обновление подписано, другое приложение не примет.
      </p>
      {update ? (
        <div className={s.update}>
          <p className={s.updateTitle}>Вышла версия {update.version}</p>
          {update.notes && <p className={s.notes}>{update.notes}</p>}
          {state.status === "installing" ? (
            <>
              <Progress
                value={Math.round((state.progress ?? 0) * 100)}
                max={100}
                label="Загрузка обновления"
              />
              <p className={s.note} role="status">
                {state.progress === null
                  ? "Загружаем…"
                  : "Загружаем, после установки приложение перезапустится…"}
              </p>
            </>
          ) : (
            <Button className={s.action} onClick={() => void install()}>
              Установить и перезапустить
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
          {state.status === "checking" ? "Проверяем…" : "Проверить обновления"}
        </Button>
      )}
      {state.status === "current" && (
        <p className={s.status} role="status">
          У вас последняя версия.
        </p>
      )}
      {state.status === "error" && (
        <p className={s.status} role="alert">
          {state.during === "check"
            ? "Не удалось проверить обновления. Проверьте подключение к интернету."
            : "Не удалось установить обновление. Попробуйте ещё раз позже."}
        </p>
      )}
      {!version && <p className={s.note}>Обновления доступны в установленном приложении.</p>}
    </section>
  );
}
