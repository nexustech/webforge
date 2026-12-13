// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { PointPopover } from "./point-popover.js";

afterEach(cleanup);

/** A button that opens a popover from itself, holding a field that takes the focus. */
function FromAnchor() {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={anchor} type="button" onClick={() => setOpen(!open)}>
        Size
      </button>
      <PointPopover anchor={anchor} open={open} onOpenChange={setOpen} label="Size">
        <input aria-label="Pixels" />
      </PointPopover>
    </>
  );
}

const pressEscape = () =>
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });

describe("PointPopover", () => {
  it("opens from an anchor, and gives it the focus back as it closes (#2447)", async () => {
    render(<FromAnchor />);
    const anchor = screen.getByRole("button", { name: "Size" });

    act(() => anchor.click());
    await screen.findByRole("dialog", { name: "Size" });
    // The focus goes in, to what it holds, as without an anchor.
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Pixels" }));

    pressEscape();
    expect(screen.queryByRole("dialog")).toBeNull();
    // Radix hands the focus on the tick after the popover goes.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(document.activeElement).toBe(anchor);
  });

  it("opens at a point, from a box of the size given", async () => {
    render(
      <PointPopover
        at={{ x: 10, y: 20 }}
        size={{ width: 30, height: 40 }}
        open
        onOpenChange={() => undefined}
        label="At a point"
      >
        <p>Here</p>
      </PointPopover>,
    );

    expect((await screen.findByRole("dialog", { name: "At a point" })).textContent).toBe("Here");
  });
});
