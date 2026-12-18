import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { sampleToday } from "../../fixtures/today";
import { expectAccessible } from "../../test/axe";
import { AppShell } from "../shell/AppShell";
import { TopicTree } from "../shell/TopicTree";
import { TodayEmpty, TodayScreen } from "./TodayScreen";

describe("TodayScreen", () => {
  it("states today's work and starts the review", async () => {
    const onStart = vi.fn();
    const { container } = render(<TodayScreen today={sampleToday} onStart={onStart} />);
    expect(
      screen.getByRole("heading", { name: "На сегодня 42 упражнения, около 18 минут" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Начать повторение/ }));
    expect(onStart).toHaveBeenCalledOnce();
    await expectAccessible(container);
  });

  it("lists fading exercises with their trace and due state", () => {
    render(<TodayScreen today={sampleToday} onStart={() => {}} />);
    const section = screen.getByRole("region", { name: "Бледнеет быстрее всего" });
    const rows = within(section).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    const first = rows[0] as HTMLElement;
    expect(within(first).getByText("Биохимия › Цикл Кребса")).toBeInTheDocument();
    expect(within(first).getByRole("img")).toHaveAccessibleName("Вспомните с вероятностью 22%");
    expect(within(first).getByText("просрочено на 1 день")).toBeInTheDocument();
  });

  it("offers no start button when nothing is due", () => {
    render(<TodayScreen today={{ ...sampleToday, dueCount: 0, fading: [] }} onStart={() => {}} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});

describe("TodayEmpty", () => {
  it("disables actions that are not wired yet", () => {
    render(<TodayEmpty date={sampleToday.date} />);
    expect(screen.getByRole("button", { name: "Создать тему" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Импортировать пакет" })).toBeDisabled();
  });

  it("calls the handlers it is given", async () => {
    const onCreate = vi.fn();
    const onImport = vi.fn();
    render(<TodayEmpty date={sampleToday.date} onCreate={onCreate} onImport={onImport} />);
    await userEvent.click(screen.getByRole("button", { name: "Создать тему" }));
    await userEvent.click(screen.getByRole("button", { name: "Импортировать пакет" }));
    expect(onCreate).toHaveBeenCalledOnce();
    expect(onImport).toHaveBeenCalledOnce();
  });
});

describe("TopicTree in the shell", () => {
  it("renders nested topics per space and reports selection", async () => {
    const onSelect = vi.fn();
    const { container } = render(
      <AppShell
        sidebar={<TopicTree spaces={sampleToday.spaces} currentId={12} onSelect={onSelect} />}
      >
        <p>main</p>
      </AppShell>,
    );
    const nav = screen.getByRole("navigation", { name: "Темы" });
    expect(
      within(nav).getByRole("heading", { name: "Медуниверситет, 2 курс" }),
    ).toBeInTheDocument();
    const neck = within(nav).getByRole("button", { name: /^Мышцы шеи/ });
    expect(neck).toHaveAttribute("aria-current", "page");
    expect(neck.closest("li")).toHaveAttribute("data-nested");
    await userEvent.click(within(nav).getByRole("button", { name: /^Цикл Кребса/ }));
    expect(onSelect).toHaveBeenCalledWith(21);
    expect(screen.getByText("Чем бледнее тема, тем больше в ней забылось.")).toBeInTheDocument();
    await expectAccessible(container);
  });

  it("shows no legend without spaces", () => {
    render(<TopicTree spaces={[]} onSelect={() => {}} />);
    expect(screen.queryByText(/Чем бледнее/)).not.toBeInTheDocument();
  });
});
