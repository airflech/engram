import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { OrderingQuestion } from "./Structured";

function Harness({ initial }: { initial: number[] }) {
  const [order, setOrder] = useState(initial);
  return (
    <OrderingQuestion items={["A", "B", "C"]} order={order} onChange={setOrder} checked={false} />
  );
}

const rows = () =>
  within(screen.getByRole("list", { name: "Порядок" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent?.replace(/[^ABC]/g, ""));

describe("OrderingQuestion", () => {
  it("moves a row dragged by its handle past the middles of the others", () => {
    render(<Harness initial={[2, 0, 1]} />);
    // Rows 40px tall, stacked from y = 0.
    screen.getAllByRole("listitem").forEach((li, i) => {
      li.getBoundingClientRect = () => ({ top: i * 40, height: 40 }) as DOMRect;
    });
    const handle = screen.getAllByTitle("Перетащите")[0] as HTMLElement;
    fireEvent.pointerDown(handle, { button: 0 });
    expect(handle.closest("li")).toHaveAttribute("data-dragging");
    fireEvent.pointerMove(window, { clientY: 70 });
    expect(rows()).toEqual(["A", "C", "B"]);
    fireEvent.pointerMove(window, { clientY: 115 });
    expect(rows()).toEqual(["A", "B", "C"]);
    fireEvent.pointerUp(window);
    expect(screen.getAllByRole("listitem").some((li) => li.hasAttribute("data-dragging"))).toBe(
      false,
    );
    fireEvent.pointerMove(window, { clientY: 0 });
    expect(rows()).toEqual(["A", "B", "C"]);
    fireEvent.pointerDown(handle, { button: 2 });
    expect(screen.getAllByRole("listitem").some((li) => li.hasAttribute("data-dragging"))).toBe(
      false,
    );
  });
});
