import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import type { Route } from "../../app/navigation";
import { sampleLibrary } from "../../fixtures/library";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { RECHECK_MS, type Updater } from "../../lib/updates";
import { NOW } from "../../test/app";

const fake = (over: Partial<Updater> = {}): Updater => ({
  version: () => Promise.resolve("1.0.0"),
  check: vi.fn(() => Promise.resolve({ version: "1.1.0", notes: null })),
  install: vi.fn(() => Promise.resolve()),
  ...over,
});

const renderWith = (updater: Updater, route?: Route) => {
  render(
    <App
      backend={createMemoryBackend(sampleLibrary, { now: NOW })}
      now={NOW}
      updater={updater}
      {...(route && { initialRoute: route })}
    />,
  );
  return userEvent.setup();
};

const title = "Вышла версия 1.1.0";

afterEach(() => vi.restoreAllMocks());

describe("UpdateNotice", () => {
  it("installs in place and shows the progress", async () => {
    let progress: (fraction: number | null) => void = () => {};
    const updater = fake({
      install: (onProgress) => {
        progress = onProgress;
        return new Promise(() => {});
      },
    });
    const user = renderWith(updater);
    await user.click(await screen.findByRole("button", { name: "Обновить" }));
    act(() => progress(0.4));
    expect(screen.getByRole("progressbar", { name: "Загрузка обновления" })).toHaveAttribute(
      "aria-valuenow",
      "40",
    );
    expect(screen.queryByRole("button", { name: "Позже" })).not.toBeInTheDocument();
  });

  it("offers another try when installing fails", async () => {
    const user = renderWith(fake({ install: () => Promise.reject(new Error("network")) }));
    await user.click(await screen.findByRole("button", { name: "Обновить" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось установить обновление");
    expect(screen.getByRole("button", { name: "Повторить" })).toBeInTheDocument();
  });

  it("stays away after Later until a newer version comes out", async () => {
    let latest = "1.1.0";
    const clock = vi.spyOn(Date, "now");
    const start = Date.now();
    const updater = fake({
      check: vi.fn(() => Promise.resolve({ version: latest, notes: null })),
    });
    const user = renderWith(updater);
    await user.click(await screen.findByRole("button", { name: "Позже" }));
    expect(screen.queryByText(title)).not.toBeInTheDocument();

    fireEvent.focus(window);
    expect(updater.check).toHaveBeenCalledTimes(1);

    latest = "1.2.0";
    clock.mockReturnValue(start + RECHECK_MS + 60_000);
    fireEvent.focus(window);
    expect(await screen.findByText("Вышла версия 1.2.0")).toBeInTheDocument();
  });

  it("does not offer a restart over an open editor", async () => {
    const deckId = 1;
    const updater = fake();
    renderWith(updater, { name: "new-exercise", deckId });
    await vi.waitFor(() => expect(updater.check).toHaveBeenCalled());
    await act(() => Promise.resolve());
    expect(screen.queryByText(title)).not.toBeInTheDocument();
  });
});
