import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp } from "../../test/app";
import { expectAccessible } from "../../test/axe";
import { size } from "./format";

describe("Backups", () => {
  it("formats sizes", () => {
    expect(size(200)).toBe("1 КБ");
    expect(size(640 * 1024)).toBe("640 КБ");
    expect(size(1.25 * 1024 * 1024)).toMatch(/^1,(2|3) МБ$/);
  });

  it("saves a copy and restores it after confirmation", async () => {
    const { user, container } = renderApp();
    await user.click(await screen.findByRole("button", { name: "Настройки" }));
    expect(await screen.findByText("Копий пока нет.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Сохранить копию сейчас" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Копия сохранена");
    const rows = within(screen.getByRole("list", { name: "Сохранённые копии" })).getAllByRole(
      "listitem",
    );
    expect(rows).toHaveLength(1);
    await expectAccessible(container);

    // Change the library, then go back to the copy.
    const sidebar = screen.getByRole("navigation", { name: "Темы" });
    expect(within(sidebar).getByText("Анатомия")).toBeInTheDocument();
    await user.click(within(sidebar).getByRole("button", { name: "Новое пространство" }));
    await user.keyboard("Физика{Enter}");
    await user.keyboard("{Escape}");
    expect(await within(sidebar).findByText("Физика")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Настройки" }));
    await user.click(await screen.findByRole("button", { name: /Восстановить копию от/ }));
    const dialog = screen.getByRole("dialog", { name: "Восстановить библиотеку из копии?" });
    await user.click(within(dialog).getByRole("button", { name: "Восстановить" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Библиотека восстановлена");
    expect(within(sidebar).queryByText("Физика")).not.toBeInTheDocument();
    // The library before the restore was kept as a copy too.
    expect(
      within(screen.getByRole("list", { name: "Сохранённые копии" })).getAllByRole("listitem"),
    ).toHaveLength(2);
  });
});
