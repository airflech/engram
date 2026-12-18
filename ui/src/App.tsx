import { useEffect, useState } from "react";
import { getAppInfo, type AppInfo } from "./lib/api";

type State =
  | { status: "loading" }
  | { status: "ready"; info: AppInfo | null }
  | { status: "error"; message: string };

/**
 * Placeholder shell for phase 0: proves the UI talks to the Rust core and
 * the database. The real design system arrives in phase 1.
 */
export function App() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    getAppInfo()
      .then((info) => setState({ status: "ready", info }))
      .catch((err: unknown) =>
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) }),
      );
  }, []);

  return (
    <main className="shell">
      <h1>engram</h1>
      <p>Тренажёр памяти. Здесь появятся ваши темы и упражнения.</p>
      <Status state={state} />
    </main>
  );
}

function Status({ state }: { state: State }) {
  switch (state.status) {
    case "loading":
      return <p role="status">Открываем базу…</p>;
    case "error":
      return <p role="alert">Не удалось открыть базу: {state.message}</p>;
    case "ready":
      if (!state.info) {
        return <p role="status">Режим разработки интерфейса: ядро не подключено.</p>;
      }
      return (
        <p role="status">
          Версия {state.info.version} · схема БД v{state.info.schemaVersion} · пространств:{" "}
          {state.info.spaces}
        </p>
      );
  }
}
