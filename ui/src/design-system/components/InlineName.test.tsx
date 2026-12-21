import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InlineName } from "./InlineName";

describe("InlineName", () => {
  it("can be typed in and cancelled right after a failed save", async () => {
    let fail: (error: Error) => void = () => {};
    const onSubmit = vi.fn(() => new Promise<void>((_resolve, reject) => (fail = reject)));
    const onCancel = vi.fn();
    render(<InlineName label="Название" onSubmit={onSubmit} onCancel={onCancel} />);
    const input = screen.getByLabelText("Название");
    fireEvent.change(input, { target: { value: "Химия" } });
    fireEvent.keyDown(input, { key: "Enter" });
    // A disabled field drops the keyboard focus in a browser, so it must stay enabled.
    expect(input).toBeEnabled();
    expect(input).toHaveAttribute("readonly");
    // A second Enter while saving does not save twice.
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);

    await act(async () => {
      fail(new Error("Уже есть"));
      await Promise.resolve();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Уже есть");
    expect(input).toHaveFocus();
    expect(input).not.toHaveAttribute("readonly");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
