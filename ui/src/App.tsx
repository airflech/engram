import { useEffect, useState } from "react";
import { AppShell } from "./features/shell/AppShell";
import { TopicTree } from "./features/shell/TopicTree";
import { TodayEmpty, TodayScreen } from "./features/today/TodayScreen";
import { getAppInfo, type AppInfo } from "./lib/api";

type State =
  | { status: "loading" }
  | { status: "ready"; info: AppInfo | null }
  | { status: "error"; message: string };

export function App({ now = () => new Date() }: { now?: () => Date }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    getAppInfo()
      .then((info) => setState({ status: "ready", info }))
      .catch((err: unknown) =>
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) }),
      );
  }, []);

  return (
    <AppShell sidebar={<TopicTree spaces={[]} onSelect={() => {}} />}>
      <Body state={state} date={now()} />
    </AppShell>
  );
}

function Body({ state, date }: { state: State; date: Date }) {
  switch (state.status) {
    case "loading":
      return <p role="status">Открываем базу…</p>;
    case "error":
      return (
        <p role="alert">Не удалось открыть базу: {state.message}. Перезапустите приложение.</p>
      );
    case "ready":
      // Topics and exercises arrive in phase 3; until then a filled database
      // can only mean nothing is due.
      if (state.info && state.info.spaces > 0) {
        return (
          <TodayScreen
            today={{ date, dueCount: 0, minutes: 0, spaces: [], fading: [] }}
            onStart={() => {}}
          />
        );
      }
      return (
        <>
          <TodayEmpty date={date} />
          {!state.info && (
            <p role="status" style={{ marginTop: 32, fontSize: 13, color: "var(--color-muted)" }}>
              Режим разработки интерфейса: ядро не подключено.
            </p>
          )}
        </>
      );
  }
}
