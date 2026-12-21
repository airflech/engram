import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryBackend } from "../../lib/memoryBackend";
import { NOW, renderApp } from "../../test/app";
import { sampleLibrary } from "../../fixtures/library";
import { expectAccessible } from "../../test/axe";

describe("Settings", () => {
  afterEach(() => {
    localStorage.removeItem("engram.theme");
    delete document.documentElement.dataset.theme;
  });

  it("changes the theme at once", async () => {
    const { user, container } = renderApp({ route: { name: "settings" } });
    expect(await screen.findByRole("radio", { name: "Как в системе" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Тёмная" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByRole("radio", { name: "Тёмная" })).toBeChecked();
    await screen.findByLabelText("Новых в день");
    await expectAccessible(container);
  });

  it("limits new exercises a day", async () => {
    const backend = createMemoryBackend(sampleLibrary, { now: NOW });
    const { user } = renderApp({ backend, route: { name: "settings" } });
    const field = await screen.findByLabelText("Новых в день");
    expect(field).toHaveValue("20");
    await user.clear(field);
    await user.type(field, "много{Enter}");
    expect(screen.getByText("Введите число от 0 до 1000")).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, "2{Enter}");
    expect(await screen.findByText("Сохранено")).toBeInTheDocument();
    expect(await backend.newPerDay()).toBe(2);
    expect(screen.getByText(/Если каждый день брать 2 новых.*10 минут в день/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Сегодня" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: /На сегодня 2 упражнения/ }),
    ).toBeInTheDocument();
  });
});
