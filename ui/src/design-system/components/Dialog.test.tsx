import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";

describe("Dialog", () => {
  it("opens modally, closes on Escape and on the backdrop", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Dialog open title="Удалить?" onClose={onClose} actions={<button type="button">Да</button>}>
        <p>Это нельзя отменить.</p>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "Удалить?" });
    expect(dialog).toHaveAttribute("open");
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText("Это нельзя отменить."));
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(
      <Dialog open={false} title="Удалить?" onClose={onClose} actions={null}>
        <p>Это нельзя отменить.</p>
      </Dialog>,
    );
    expect(screen.queryByText("Это нельзя отменить.")).not.toBeInTheDocument();
  });
});
