import { NavigationProvider, useNavigation, type Route } from "./app/navigation";
import { DeckScreen } from "./features/deck/DeckScreen";
import { ExerciseEditor } from "./features/editor/ExerciseEditor";
import { LibraryProvider, useLibrary } from "./features/library/library";
import { Sidebar } from "./features/library/Sidebar";
import { AppShell } from "./features/shell/AppShell";
import { TodayRoute } from "./features/today/TodayRoute";
import { BackendProvider, type Backend } from "./lib/backend";

export interface AppProps {
  backend: Backend;
  /** True when running on demo data in a browser, without the core. */
  demo?: boolean;
  now?: () => Date;
  initialRoute?: Route;
}

export function App({ backend, demo = false, now = () => new Date(), initialRoute }: AppProps) {
  return (
    <BackendProvider backend={backend}>
      <LibraryProvider>
        <NavigationProvider {...(initialRoute && { initial: initialRoute })}>
          <AppShell
            sidebar={<Sidebar />}
            {...(demo && { notice: "Демо-данные: ядро не подключено, изменения не сохраняются" })}
          >
            <Main now={now} />
          </AppShell>
        </NavigationProvider>
      </LibraryProvider>
    </BackendProvider>
  );
}

function Main({ now }: { now: () => Date }) {
  const { state } = useLibrary();
  const { route } = useNavigation();
  if (state.status === "loading") return <p role="status">Открываем базу…</p>;
  if (state.status === "error") {
    return <p role="alert">Не удалось открыть базу: {state.message}. Перезапустите приложение.</p>;
  }
  switch (route.name) {
    case "today":
      return <TodayRoute now={now} />;
    case "deck":
      return <DeckScreen key={route.deckId} deckId={route.deckId} />;
    case "new-exercise":
      return <ExerciseEditor key={`new-${route.deckId}`} deckId={route.deckId} />;
    case "edit-exercise":
      return (
        <ExerciseEditor
          key={route.exerciseId}
          deckId={route.deckId}
          exerciseId={route.exerciseId}
        />
      );
  }
}
