import { useEffect, useMemo, useRef, useState } from "react";
import { NavigationProvider, useNavigation, type Route } from "./app/navigation";
import { DeckScreen } from "./features/deck/DeckScreen";
import { WaitingScreen } from "./features/assistant/WaitingScreen";
import { ExerciseEditor } from "./features/editor/ExerciseEditor";
import { GenerateScreen } from "./features/ai/GenerateScreen";
import { ImportScreen } from "./features/import/ImportScreen";
import { LibraryProvider, useLibrary } from "./features/library/library";
import { Sidebar } from "./features/library/Sidebar";
import { SessionRoute } from "./features/session/SessionRoute";
import { AppShell } from "./features/shell/AppShell";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { StatsRoute } from "./features/stats/StatsRoute";
import { TodayRoute } from "./features/today/TodayRoute";
import { UpdateNotice } from "./features/updates/UpdateNotice";
import { BackendProvider, useBackend, type Backend } from "./lib/backend";
import { noUpdater, UpdatesProvider, type Updater } from "./lib/updates";
import { isKey } from "./lib/keys";
import { ZoomProvider, type Zoomer } from "./lib/zoom";
import { CommandPalette } from "./features/palette/CommandPalette";
import { commandsFor } from "./features/palette/commands";
import { t } from "./i18n";
import { LocaleProvider } from "./i18n/LocaleProvider";
import type { Locale } from "./i18n";

export interface AppProps {
  backend: Backend;
  /** True when running on demo data in a browser, without the core. */
  demo?: boolean;
  now?: () => Date;
  initialRoute?: Route;
  /** Where updates come from; none outside the desktop app. */
  updater?: Updater;
  /** Scales the interface to the window; none in a browser, which has its own zoom. */
  zoomer?: Zoomer | null;
  /** Interface language; the saved or system one when omitted. */
  locale?: Locale;
}

export function App({
  backend,
  demo = false,
  now = () => new Date(),
  initialRoute,
  updater = noUpdater,
  zoomer = null,
  locale,
}: AppProps) {
  return (
    <ZoomProvider zoomer={zoomer}>
      <UpdatesProvider updater={updater} checkOnStart={!demo}>
        <BackendProvider backend={backend}>
          <LibraryProvider>
            <NavigationProvider {...(initialRoute && { initial: initialRoute })}>
              <LocaleProvider {...(locale && { initial: locale })}>
                <Shell demo={demo} now={now} />
              </LocaleProvider>
            </NavigationProvider>
          </LibraryProvider>
        </BackendProvider>
      </UpdatesProvider>
    </ZoomProvider>
  );
}

/** A session takes the whole window; everything else sits beside the topic tree. */
function Shell({ demo, now }: { demo: boolean; now: () => Date }) {
  const { route, go } = useNavigation();
  const { state } = useLibrary();
  const backend = useBackend();
  const [palette, setPalette] = useState(false);
  // Settings show the update themselves; elsewhere here a restart would drop the draft.
  const announce = !["settings", "generate", "new-exercise", "edit-exercise"].includes(route.name);
  const inSession = route.name === "session" && state.status === "ready";
  // ⌘K in a text area makes a cloze gap in the editor; everywhere else it opens the palette.
  useEffect(() => {
    if (inSession) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isKey(e, "k") || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (
        e.defaultPrevented ||
        (e.target instanceof HTMLElement && e.target.tagName === "TEXTAREA")
      )
        return;
      e.preventDefault();
      setPalette((open) => !open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inSession]);
  const commands = useMemo(
    () =>
      state.status === "ready"
        ? commandsFor(state.summary, go, { backup: () => void backend.createBackup() })
        : [],
    [state, go, backend],
  );
  if (route.name === "session" && state.status === "ready")
    return (
      <SessionRoute
        key={JSON.stringify(route.source ?? null)}
        now={now}
        {...(route.source && { source: route.source })}
      />
    );
  return (
    <>
      <AppShell
        page={JSON.stringify(route)}
        sidebar={<Sidebar />}
        {...(demo && { notice: t().app.demo })}
        {...(announce && {
          banner: <UpdateNotice onDetails={() => go({ name: "settings" })} />,
        })}
      >
        <Main now={now} />
      </AppShell>
      <CommandPalette open={palette} commands={commands} onClose={() => setPalette(false)} />
    </>
  );
}

/**
 * After moving to another page, put focus on its headline so keyboard and
 * screen-reader users start there; the first page keeps the browser's focus.
 */
function useFocusOnNavigation(route: Route) {
  const first = useRef(true);
  const key = JSON.stringify(route);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // The page may still be loading; wait for its headline briefly.
    let tries = 0;
    const timer = setInterval(() => {
      const main = document.getElementById("main");
      const heading = main?.querySelector<HTMLElement>("h1");
      if (heading || ++tries > 20) {
        clearInterval(timer);
        if (!main || main.contains(document.activeElement)) return;
        const target = heading ?? main;
        if (heading) heading.tabIndex = -1;
        target.focus({ preventScroll: false });
      }
    }, 25);
    return () => clearInterval(timer);
  }, [key]);
}

function Main({ now }: { now: () => Date }) {
  const { state } = useLibrary();
  const { route } = useNavigation();
  useFocusOnNavigation(route);
  if (state.status === "loading") return <p role="status">{t().app.opening}</p>;
  if (state.status === "error") {
    return <p role="alert">{t().app.failedToOpen(state.message)}</p>;
  }
  switch (route.name) {
    case "today":
    case "session":
      return <TodayRoute now={now} />;
    case "import":
      return <ImportScreen />;
    case "generate":
      return <GenerateScreen />;
    case "stats":
      return <StatsRoute now={now} />;
    case "waiting":
      return <WaitingScreen />;
    case "settings":
      return <SettingsScreen />;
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
