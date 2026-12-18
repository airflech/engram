import { createContext, use, type ReactNode } from "react";
import type { api } from "./api";
import { MediaUrlContext } from "./mediaUrl";

/** Everything the UI can ask of the core. The Tauri `api` implements it; so does the in-memory backend. */
export type Backend = typeof api;

const BackendContext = createContext<Backend | null>(null);

export function BackendProvider({ backend, children }: { backend: Backend; children: ReactNode }) {
  return (
    <BackendContext value={backend}>
      <MediaUrlContext value={backend.mediaUrl}>{children}</MediaUrlContext>
    </BackendContext>
  );
}

// Hooks live next to their provider on purpose; fast refresh reloads this file whole.
// eslint-disable-next-line react-refresh/only-export-components
export function useBackend(): Backend {
  const backend = use(BackendContext);
  if (!backend) throw new Error("useBackend outside BackendProvider");
  return backend;
}
