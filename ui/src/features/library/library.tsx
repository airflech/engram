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
