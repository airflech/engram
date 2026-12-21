import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useBackend } from "../../lib/backend";
import type { TodaySummary } from "../../lib/bindings";

export type LibraryState =
  | { status: "loading" }
  | { status: "ready"; summary: TodaySummary }
  | { status: "error"; message: string };

export interface Library {
  state: LibraryState;
  /** Load the summary again, after anything changed. */
  refresh: () => Promise<void>;
}

/** How often to look for changes made by another program. */
const LOOK_EVERY_MS = 3000;

const LibraryContext = createContext<Library | null>(null);

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Keeps the Today summary (topics, counts, fading list) and reloads it on demand. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const [state, setState] = useState<LibraryState>({ status: "loading" });

  const refresh = useCallback(async () => {
    try {
      setState({ status: "ready", summary: await backend.todaySummary() });
    } catch (error) {
      setState({ status: "error", message: messageOf(error) });
    }
  }, [backend]);

  useEffect(() => {
    let live = true;
    backend.todaySummary().then(
      (summary) => live && setState({ status: "ready", summary }),
      (error: unknown) => live && setState({ status: "error", message: messageOf(error) }),
    );
    return () => {
      live = false;
    };
  }, [backend]);

  // An AI program may change the library while the app is open. A failure here
  // changes nothing on screen: whatever the learner does next will report it.
  useEffect(() => {
    let live = true;
    let seen: number | null = null;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const now = await backend.outsideChanges();
      const changed = seen !== null && now !== seen;
      if (changed) {
        const summary = await backend.todaySummary();
        if (live) setState({ status: "ready", summary });
      }
      seen = now;
    };
    const quietly = () => void look().catch(() => {});
    quietly();
    const timer = setInterval(quietly, LOOK_EVERY_MS);
    document.addEventListener("visibilitychange", quietly);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", quietly);
    };
  }, [backend]);

  const value = useMemo(() => ({ state, refresh }), [state, refresh]);
  return <LibraryContext value={value}>{children}</LibraryContext>;
}

// Hooks live next to their provider on purpose; fast refresh reloads this file whole.
// eslint-disable-next-line react-refresh/only-export-components
export function useLibrary(): Library {
  const library = use(LibraryContext);
  if (!library) throw new Error("useLibrary outside LibraryProvider");
  return library;
}
