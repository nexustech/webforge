// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HeldCard } from "./HeldCard.js";

afterEach(cleanup);

const HELD = [
  { label: "AI (Assistant): Edited Hero title" },
  { label: "AI (Assistant): Added Text to Hero" },
];

describe("the card for a reply's held changes (6.9e, AIA-5)", () => {
  it("lists what would change, with its links by host, and applies or discards them", async () => {
    const onApply = vi.fn();
    const onDiscard = vi.fn();
    render(
      <HeldCard
        held={HELD}
        links={[{ host: "paypa1.example", href: "https://paypa1.example/pay" }]}
        applying={false}
        onApply={onApply}
        onDiscard={onDiscard}
      />,
    );
    expect(screen.getByRole("region", { name: "2 changes are waiting for you" })).toBeDefined();
    expect(screen.getByText("Nothing on your site has changed yet.")).toBeDefined();
    expect(screen.getByText("Edited Hero title")).toBeDefined();
    expect(screen.getByText("paypa1.example")).toBeDefined();
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Apply Changes" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(onApply).toHaveBeenCalledOnce();
    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it("can't be applied twice while applying", () => {
    render(<HeldCard held={HELD} links={[]} applying onApply={vi.fn()} onDiscard={vi.fn()} />);
    // Off, saying why, and still in the keyboard's reach (#2187).
    for (const name of ["Applying…", "Discard"]) {
      expect(screen.getByRole("button", { name }).getAttribute("aria-disabled")).toBe("true");
    }
  });

  it("is named by the label it shows, at rest and while applying, not the room kept for the other (#2717)", () => {
    const { rerender } = render(
      <HeldCard held={HELD} links={[]} applying={false} onApply={vi.fn()} onDiscard={vi.fn()} />,
    );
    for (const [applying, label] of [
      [false, "Apply Changes"],
      [true, "Applying…"],
    ] as const) {
      rerender(
        <HeldCard
          held={HELD}
          links={[]}
          applying={applying}
          onApply={vi.fn()}
          onDiscard={vi.fn()}
        />,
      );
      const button = screen.getByRole("button", { name: label });
      expect(button.textContent).toBe(label);
      expect(button.hasAttribute("aria-label")).toBe(false);
    }
  });

  it("says why nothing is waiting any more: discarded, or dropped for a new message", () => {
    const { rerender } = render(
      <HeldCard
        held={[]}
        links={[]}
        outcome="discarded"
        applying={false}
        onApply={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );
    expect(screen.getByRole("status").textContent).toMatch(/were discarded/);
    rerender(
      <HeldCard
        held={[]}
        links={[]}
        outcome="replaced"
        applying={false}
        onApply={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );
    expect(screen.getByRole("status").textContent).toMatch(/when you sent a new message/);
    rerender(
      <HeldCard
        held={[]}
        links={[]}
        outcome="unavailable"
        applying={false}
        onApply={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );
    expect(screen.getByRole("status").textContent).toMatch(/aren't available any more/);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
