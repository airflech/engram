/* eslint-disable react-refresh/only-export-components -- provider, hook and adapters belong together */
import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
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

export interface AvailableUpdate {
  version: string;
  /** Release notes as written on the release, if any. */
  notes: string | null;
}

/** Where updates come from: GitHub releases in the desktop app, nothing elsewhere. */
export interface Updater {
  /** The running version; null outside the desktop app. */
  version(): Promise<string | null>;
  check(): Promise<AvailableUpdate | null>;
  /** Download and install the update found by the last check, then restart. */
  install(onProgress: (fraction: number | null) => void): Promise<void>;
}

export const noUpdater: Updater = {
  version: () => Promise.resolve(null),
  check: () => Promise.resolve(null),
  install: () => Promise.resolve(),
};

/** The Tauri updater: signed builds from the project's GitHub releases. */
export function tauriUpdater(): Updater {
  type Found = Awaited<ReturnType<typeof import("@tauri-apps/plugin-updater").check>>;
  let found: Found = null;
  return {
    version: () => getVersion(),
    check: async () => {
      const { check } = await import("@tauri-apps/plugin-updater");
      found = await check();
      return found ? { version: found.version, notes: found.body ?? null } : null;
    },
    install: async (onProgress) => {
      if (!found) return;
      let total = 0;
      let done = 0;
      await found.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? 0;
        if (e.event === "Progress") {
          done += e.data.chunkLength;
          onProgress(total ? Math.min(1, done / total) : null);
        }
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}

export const defaultUpdater = (): Updater => (isTauri() ? tauriUpdater() : noUpdater);

export type UpdateState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "current" }
  | { status: "available"; update: AvailableUpdate }
  | { status: "installing"; update: AvailableUpdate; progress: number | null }
  | { status: "error"; during: "check" | "install"; update?: AvailableUpdate };

interface Updates {
  version: string | null;
  state: UpdateState;
  check: () => Promise<void>;
  install: () => Promise<void>;
  /** The version put off until the next start; a newer one is announced again. */
  postponed: string | null;
  postpone: () => void;
}

/** How long an open app waits before it looks for a new version again. */
export const RECHECK_MS = 4 * 60 * 60 * 1000;
const TICK_MS = 15 * 60 * 1000;

const UpdatesContext = createContext<Updates | null>(null);

/** Checks quietly on start and every few hours; the learner decides when to install. */
export function UpdatesProvider({
  updater,
  checkOnStart = true,
  children,
}: {
  updater: Updater;
  checkOnStart?: boolean;
  children: ReactNode;
}) {
  const [version, setVersion] = useState<string | null>(null);
  const [state, setState] = useState<UpdateState>({ status: "idle" });
  const [postponed, setPostponed] = useState<string | null>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const check = useCallback(async () => {
    setState({ status: "checking" });
    try {
      const update = await updater.check();
      setState(update ? { status: "available", update } : { status: "current" });
    } catch {
      setState({ status: "error", during: "check" });
    }
  }, [updater]);

  const install = useCallback(async () => {
    const current = stateRef.current;
    if (current.status !== "available" && !(current.status === "error" && current.update)) return;
    const update = current.update as AvailableUpdate;
    setState({ status: "installing", update, progress: null });
    try {
      await updater.install((progress) => setState({ status: "installing", update, progress }));
    } catch {
      setState({ status: "error", during: "install", update });
    }
  }, [updater]);

  useEffect(() => {
    void updater.version().then(setVersion, () => setVersion(null));
    if (!checkOnStart) return;
    let checkedAt = 0;
    const quietCheck = () => {
      const { status } = stateRef.current;
      if (status === "installing" || status === "checking") return;
      if (Date.now() - checkedAt < RECHECK_MS) return;
      checkedAt = Date.now();
      // A failed quiet check says nothing: the learner may simply be offline.
      void updater.check().then(
        (update) => {
          if (update && stateRef.current.status !== "installing")
            setState({ status: "available", update });
        },
        () => {},
      );
    };
    quietCheck();
    // Timers stop while a laptop sleeps, so coming back to the window counts too.
    const timer = window.setInterval(quietCheck, TICK_MS);
    window.addEventListener("focus", quietCheck);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", quietCheck);
    };
  }, [updater, checkOnStart]);

  const postpone = useCallback(() => {
    const current = stateRef.current;
    if ("update" in current && current.update) setPostponed(current.update.version);
  }, []);

  const value = useMemo(
    () => ({ version, state, check, install, postponed, postpone }),
    [version, state, check, install, postponed, postpone],
  );
  return <UpdatesContext value={value}>{children}</UpdatesContext>;
}

export function useUpdates(): Updates {
  const updates = use(UpdatesContext);
  if (!updates) throw new Error("useUpdates outside UpdatesProvider");
  return updates;
}
