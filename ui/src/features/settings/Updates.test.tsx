import { screen } from "@testing-library/react";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import { sampleLibrary } from "../../fixtures/library";
import { createMemoryBackend } from "../../lib/memoryBackend";
import type { Updater } from "../../lib/updates";
import { NOW } from "../../test/app";

const fake = (over: Partial<Updater> = {}): Updater => ({
  version: () => Promise.resolve("0.1.1"),
  check: () => Promise.resolve({ version: "0.2.0", notes: "Статистика и цели" }),
  install: vi.fn(() => Promise.resolve()),
  ...over,
});

const renderWith = (updater: Updater) => {
  const user = userEvent.setup();
  render(
    <App backend={createMemoryBackend(sampleLibrary, { now: NOW })} now={NOW} updater={updater} />,
  );
  return user;
};

describe("Updates", () => {
  it("tells about a new version on start and shows what is new in settings", async () => {
    const updater = fake();
    const user = renderWith(updater);
    expect(await screen.findByText(/Вышла версия 0\.2\.0/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Что нового" }));
    expect(
      await screen.findByText("Установлена версия 0.1.1.", { exact: false }),
    ).toBeInTheDocument();
    expect(screen.getByText("Статистика и цели")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Установить и перезапустить" }));
    expect(updater.install).toHaveBeenCalledOnce();
  });

  it("says when the version is current, and when checking fails", async () => {
    let fail = false;
    const user = renderWith(
      fake({
        check: () => (fail ? Promise.reject(new Error("offline")) : Promise.resolve(null)),
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Настройки" }));
    await user.click(await screen.findByRole("button", { name: "Проверить обновления" }));
    expect(await screen.findByText("У вас последняя версия.")).toBeInTheDocument();
    fail = true;
    await user.click(screen.getByRole("button", { name: "Проверить обновления" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось проверить обновления");
  });

  it("reports a failed install and lets the learner retry", async () => {
    const user = renderWith(fake({ install: () => Promise.reject(new Error("network")) }));
    await user.click(await screen.findByRole("button", { name: "Что нового" }));
    await user.click(await screen.findByRole("button", { name: "Установить и перезапустить" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось установить обновление");
    expect(screen.getByRole("button", { name: "Установить и перезапустить" })).toBeInTheDocument();
  });

  it("offers no check outside the desktop app", async () => {
    const user = renderWith({
      version: () => Promise.resolve(null),
      check: () => Promise.resolve(null),
      install: () => Promise.resolve(),
    });
    await user.click(await screen.findByRole("button", { name: "Настройки" }));
    expect(await screen.findByRole("button", { name: "Проверить обновления" })).toBeDisabled();
    expect(screen.getByText("Обновления доступны в установленном приложении.")).toBeInTheDocument();
  });
});
