/* eslint-disable react-refresh/only-export-components -- test helper, not a module the dev server refreshes */
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import type { Route } from "../app/navigation";
import { sampleLibrary } from "../fixtures/library";
import type { Backend } from "../lib/backend";
import { createMemoryBackend, type MemorySeed } from "../lib/memoryBackend";

export const NOW = () => new Date(2026, 11, 18, 9);

/** Render the whole app on an in-memory library. */
export function renderApp({
  seed = sampleLibrary,
  backend = createMemoryBackend(seed, { now: NOW }),
  route,
}: { seed?: MemorySeed; backend?: Backend; route?: Route } = {}) {
  const user = userEvent.setup();
  const view = render(<App backend={backend} now={NOW} {...(route && { initialRoute: route })} />);
  return { ...view, user, backend };
}
