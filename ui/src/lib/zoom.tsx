/* eslint-disable react-refresh/only-export-components -- provider, hook and adapters belong together */
import { isTauri } from "@tauri-apps/api/core";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/** Window size in logical pixels, as if the zoom were 100%. */
export interface WindowSize {
  width: number;
  height: number;
}

/** Scales the whole page, as a browser's own zoom does. */
export interface Zoomer {
  size(): Promise<WindowSize>;
  /** Calls back after the window changes size; returns how to stop. */
  onResize(callback: () => void): () => void;
  set(factor: number): Promise<void>;
}

/** Zoom of the desktop window. A browser has its own, so there is none there. */
export function tauriZoomer(): Zoomer {
  const windowApi = import("@tauri-apps/api/window");
  const webviewApi = import("@tauri-apps/api/webview");
  return {
    size: async () => {
      const w = (await windowApi).getCurrentWindow();
      // Asked of the window, not the page: page pixels change with the zoom itself.
      const [size, scale] = await Promise.all([w.innerSize(), w.scaleFactor()]);
      return { width: size.width / scale, height: size.height / scale };
    },
    onResize: (callback) => {
      const stops = windowApi.then(({ getCurrentWindow }) => {
        const w = getCurrentWindow();
        return Promise.all([w.onResized(callback), w.onScaleChanged(callback)]);
      });
      stops.catch(() => {});
      return () => void stops.then((all) => all.forEach((stop) => stop())).catch(() => {});
    },
    set: async (factor) => (await webviewApi).getCurrentWebview().setZoom(factor),
  };
}

export const defaultZoomer = (): Zoomer | null => (isTauri() ? tauriZoomer() : null);

export const LEVELS = [0.9, 1, 1.25, 1.5, 1.75, 2] as const;
export type ZoomChoice = "auto" | (typeof LEVELS)[number];

/** The window the layout is drawn for at 100%. */
const BASE: WindowSize = { width: 1280, height: 800 };
const MAX_AUTO = 1.75;

/**
 * Zoom that fits the window: 100% up to the base size, then growing more
 * slowly than the window, so a large screen shows both bigger text and more.
 */
export function autoZoom({ width, height }: WindowSize): number {
  const ratio = Math.min(width / BASE.width, height / BASE.height);
  const factor = 1 + Math.max(0, ratio - 1) * 0.75;
  return Math.min(MAX_AUTO, Math.round(factor * 20) / 20);
}

/** The next level above or below `from`, for Ctrl + and Ctrl −. */
export function stepZoom(from: number, by: 1 | -1): (typeof LEVELS)[number] {
  const found =
    by > 0
      ? LEVELS.find((l) => l > from + 0.001)
      : [...LEVELS].reverse().find((l) => l < from - 0.001);
  return found ?? (by > 0 ? 2 : 0.9);
}

const KEY = "engram.zoom";

export function savedZoom(): ZoomChoice {
  try {
    const saved = Number(localStorage.getItem(KEY));
    return LEVELS.find((l) => l === saved) ?? "auto";
  } catch {
    return "auto";
  }
}

function saveZoom(choice: ZoomChoice) {
  try {
    localStorage.setItem(KEY, String(choice));
  } catch {
    // Not saved; the choice lasts until the app closes.
  }
}

interface Zoom {
  choice: ZoomChoice;
  change: (choice: ZoomChoice) => void;
}

const ZoomContext = createContext<Zoom | null>(null);

export function ZoomProvider({ zoomer, children }: { zoomer: Zoomer | null; children: ReactNode }) {
  const [choice, setChoice] = useState<ZoomChoice>(savedZoom);
  const [auto, setAuto] = useState(1);
  const factor = choice === "auto" ? auto : choice;

  useEffect(() => {
    if (!zoomer) return;
    let live = true;
    const measure = () =>
      void zoomer.size().then(
        (size) => {
          // A minimized window reports no size; keep the zoom it had.
          if (live && size.width > 0 && size.height > 0) setAuto(autoZoom(size));
        },
        () => {},
      );
    measure();
    const stop = zoomer.onResize(measure);
    return () => {
      live = false;
      stop();
    };
  }, [zoomer]);

  useEffect(() => {
    zoomer?.set(factor).catch(() => {});
  }, [zoomer, factor]);

  const change = useCallback((next: ZoomChoice) => {
    saveZoom(next);
    setChoice(next);
  }, []);

  // The keys every browser uses: Ctrl or ⌘ with +, − and 0.
  useEffect(() => {
    if (!zoomer) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (e.key === "+" || e.key === "=") change(stepZoom(factor, 1));
      else if (e.key === "-" || e.key === "_") change(stepZoom(factor, -1));
      else if (e.key === "0") change("auto");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomer, factor, change]);

  const value = useMemo(() => (zoomer ? { choice, change } : null), [zoomer, choice, change]);
  return <ZoomContext value={value}>{children}</ZoomContext>;
}

/** The interface scale; null where the browser's own zoom does the job. */
export const useZoom = (): Zoom | null => use(ZoomContext);
