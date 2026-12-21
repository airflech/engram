import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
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

/** Reviews become due by the hour, so an app left open counts them again now and then. */
const STALE_AFTER_MS = 10 * 60_000;

/** Whether what was read at `from` no longer shows today. */
const stale = (from: number) =>
  Date.now() - from >= STALE_AFTER_MS ||
  new Date(from).toDateString() !== new Date().toDateString();

const LibraryContext = createContext<Library | null>(null);

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Keeps the Today summary (topics, counts, fading list) and reloads it on demand. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const [state, setState] = useState<LibraryState>({ status: "loading" });

  const readAt = useRef(0);
  const read = useCallback(async () => {
    const at = Date.now();
    const summary = await backend.todaySummary();
    readAt.current = at;
    return summary;
  }, [backend]);

  const refresh = useCallback(async () => {
    try {
      setState({ status: "ready", summary: await read() });
    } catch (error) {
      setState({ status: "error", message: messageOf(error) });
    }
  }, [read]);

  useEffect(() => {
    let live = true;
    read().then(
      (summary) => live && setState({ status: "ready", summary }),
      (error: unknown) => live && setState({ status: "error", message: messageOf(error) }),
    );
    return () => {
      live = false;
    };
  }, [read]);

  // An AI program may change the library while the app is open, and midnight
  // starts a new day. A failure here
  // changes nothing on screen: whatever the learner does next will report it.
  useEffect(() => {
    let live = true;
    let seen: number | null = null;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const now = await backend.outsideChanges();
      if (seen !== null && (now !== seen || stale(readAt.current))) {
        const summary = await read();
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
  }, [backend, read]);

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
