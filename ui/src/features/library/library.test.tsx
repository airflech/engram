import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sampleLibrary } from "../../fixtures/library";
import { BackendProvider } from "../../lib/backend";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { LibraryProvider, useLibrary } from "./library";

function Names() {
  const { state } = useLibrary();
  return (
    <p>
      {state.status === "ready" ? state.summary.spaces.map((x) => x.name).join() : state.status}
    </p>
  );
}

describe("Changes made by another program", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const start = async () => {
    const backend = createMemoryBackend(sampleLibrary);
    const changes = vi.spyOn(backend, "outsideChanges").mockResolvedValue(1);
    const summary = vi.spyOn(backend, "todaySummary");
    render(
      <BackendProvider backend={backend}>
        <LibraryProvider>
          <Names />
        </LibraryProvider>
      </BackendProvider>,
    );
    await act(() => vi.advanceTimersByTimeAsync(10));
    return { backend, changes, summary };
  };
  const later = () => act(() => vi.advanceTimersByTimeAsync(3_100));

  it("appear without a restart, and only then the library is read again", async () => {
    const { backend, changes, summary } = await start();
    await later();
    expect(summary).toHaveBeenCalledTimes(1);
    await backend.createSpace("Химия");
    changes.mockResolvedValue(2);
    await later();
    expect(screen.getByText(/Химия/)).toBeInTheDocument();
    await later();
    expect(summary).toHaveBeenCalledTimes(2);
  });

  it("never replace the screen with an error, and are not lost by one", async () => {
    const { backend, changes, summary } = await start();
    changes.mockResolvedValue(2);
    summary.mockRejectedValueOnce(new Error("busy"));
    await backend.createSpace("Химия");
    await later();
    expect(screen.getByText(/Английский/)).toBeInTheDocument();
    await later();
    expect(screen.getByText(/Химия/)).toBeInTheDocument();
  });

  it("are not looked for while the window is hidden", async () => {
    const { changes } = await start();
    const before = changes.mock.calls.length;
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await later();
    expect(changes).toHaveBeenCalledTimes(before);
  });
});

describe("An app left open", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 18, 23, 58) });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const start = async () => {
    const b = createMemoryBackend(sampleLibrary);
    const summary = vi.spyOn(b, "todaySummary");
    render(
      <BackendProvider backend={b}>
        <LibraryProvider>
          <Names />
        </LibraryProvider>
      </BackendProvider>,
    );
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(summary).toHaveBeenCalledTimes(1);
    return summary;
  };

  it("starts the new day at midnight", async () => {
    const summary = await start();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(summary).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(65_000));
    expect(summary).toHaveBeenCalledTimes(2);
  });

  it("notices in time what has become due", async () => {
    vi.setSystemTime(new Date(2026, 11, 18, 12));
    const summary = await start();
    await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));
    expect(summary).toHaveBeenCalledTimes(2);
  });
});
