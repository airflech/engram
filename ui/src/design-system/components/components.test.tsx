import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { expectAccessible } from "../../test/axe";
import { Button, Choice, Progress, TextField, TopicItem, Trace } from ".";

describe("Button", () => {
  it("is a non-submitting button with an optional shortcut", async () => {
    const onClick = vi.fn();
    const { container } = render(
      <Button shortcut="Enter" onClick={onClick}>
        Начать повторение
      </Button>,
    );
    const button = screen.getByRole("button", { name: /Начать повторение/ });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("aria-keyshortcuts", "Enter");
    expect(button.querySelector("kbd")).toHaveTextContent("Enter");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    await expectAccessible(container);
  });

  it("renders quiet buttons without a shortcut", () => {
    render(<Button variant="quiet">Завершить</Button>);
    const button = screen.getByRole("button", { name: "Завершить" });
    expect(button).not.toHaveAttribute("aria-keyshortcuts");
    expect(button.querySelector("kbd")).toBeNull();
  });

  it("does not fire when disabled", async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Дальше
      </Button>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("Choice", () => {
  const options = [
    { value: "guess", label: "Угадываю" },
    { value: "likely", label: "Скорее знаю" },
    { value: "sure", label: "Точно знаю" },
  ] as const;

  function Harness() {
    const [value, setValue] = useState<(typeof options)[number]["value"] | null>(null);
    return (
      <Choice label="Насколько уверены?" options={options} value={value} onChange={setValue} />
    );
  }

  it("is a labelled radio group operable by mouse and keyboard", async () => {
    const { container } = render(<Harness />);
    const group = screen.getByRole("group", { name: "Насколько уверены?" });
    expect(group).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Скорее знаю"));
    expect(screen.getByLabelText("Скорее знаю")).toBeChecked();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByLabelText("Точно знаю")).toBeChecked();
    await expectAccessible(container);
  });
});

describe("TextField", () => {
  it("links label, hint and error to the input", async () => {
    const { container } = render(
      <TextField label="Ваш ответ" hint="Enter — проверить" error="Ответ пустой" matter />,
    );
    const input = screen.getByLabelText("Ваш ответ");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Enter — проверить Ответ пустой");
    await userEvent.type(input, "АТФ");
    expect(input).toHaveValue("АТФ");
    await expectAccessible(container);
  });

  it("has no description or invalid state by default", () => {
    render(<TextField label="Название темы" />);
    const input = screen.getByLabelText("Название темы");
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).not.toHaveAttribute("aria-describedby");
  });
});

describe("Progress", () => {
  it("reports progress to assistive tech and clamps", async () => {
    const { container, rerender } = render(<Progress label="Сессия" value={16} max={42} />);
    const bar = screen.getByRole("progressbar", { name: "Сессия" });
    expect(bar).toHaveAttribute("aria-valuetext", "16 из 42");
    rerender(<Progress label="Сессия" value={99} max={42} />);
    expect(bar).toHaveAttribute("aria-valuenow", "42");
    rerender(<Progress label="Сессия" value={0} max={0} />);
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    await expectAccessible(container);
  });
});

describe("Trace", () => {
  it("describes recall probability in words", () => {
    render(<Trace retention={0.35} />);
    expect(screen.getByRole("img")).toHaveAccessibleName("Вспомните с вероятностью 35%");
  });
});

describe("TopicItem", () => {
  it("draws a print that crumbles with retention and announces its state", async () => {
    const onSelect = vi.fn();
    const { container } = render(
      <ul>
        <TopicItem
          name="Цикл Кребса"
          due={15}
          retention={0.18}
          ink="green"
          depth={1}
          current
          onSelect={onSelect}
        />
      </ul>,
    );
    const button = screen.getByRole("button", { name: "Цикл Кребса: почти забыто, на сегодня 15" });
    expect(button).toHaveAttribute("aria-current", "page");
    const li = button.closest("li");
    expect(li).toHaveAttribute("data-nested");
    const line = li?.querySelector("svg path");
    expect(li?.querySelector("svg")?.getAttribute("style")).toContain("--color-topic-green");
    expect(line).toHaveAttribute("stroke-dasharray");
    await userEvent.click(button);
    expect(onSelect).toHaveBeenCalledOnce();
    await expectAccessible(container);
  });

  it("hides the counter when nothing is due", () => {
    render(
      <ul>
        <TopicItem name="Латынь" due={0} retention={0.9} ink="blue" />
      </ul>,
    );
    const button = screen.getByRole("button");
    expect(button).not.toHaveAttribute("aria-current");
    expect(button.closest("li")).not.toHaveAttribute("data-nested");
    expect(button).toHaveTextContent(/^Латынь$/);
  });
});
