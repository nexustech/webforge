// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { TooltipProvider } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { AutosaveState, SaveStatus as Status } from "./autosave.js";
import { SaveStatus } from "./SaveStatus.js";

afterEach(() => cleanup());

/** What a save refused as another site has replaced this one says (#2447). */
const NOT_OPEN =
  "Your last changes weren't saved: another site was opened in its place. Open this site again to carry on.";

/** The text of what describes `element`. */
const described = (element: HTMLElement) =>
  document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent;

/** The status in `status`, in words unless `show(false)`. */
function renderStatus(status: Status) {
  const store = createStore<AutosaveState>()(() => ({ status }));
  const onFailed = vi.fn();
  const tree = (words: boolean) => (
    <TooltipProvider>
      <SaveStatus status={store} words={words} onFailed={onFailed} />
    </TooltipProvider>
  );
  const { rerender } = render(tree(true));
  return { store, onFailed, show: (words: boolean) => rerender(tree(words)) };
}

describe("SaveStatus (P2, #1195)", () => {
  it.each([
    ["saved", "Saved", "Saving…"],
    ["saving", "Saving…", "Saved"],
  ] as const)(
    "keeps %s as wide as the other in words, and as its mark, always read out (#2515)",
    (status, label, other) => {
      const { show } = renderStatus(status);

      const region = screen.getByRole("status");
      expect(region.textContent).toBe(label);
      expect(region.querySelector("svg")).toBeNull();
      // Room for the longer of the two, so an ordinary edit moves nothing beside it.
      const words = screen.getByText(label);
      expect(words.closest("[data-room]")?.getAttribute("data-room")).toBe(other);

      show(false);
      expect(region.textContent).toBe(label);
      // The very same text, now for a screen reader only: it isn't read out again.
      expect(screen.getByText(label)).toBe(words);
      expect(words.closest(".sr-only")).not.toBeNull();
      expect(region.querySelectorAll("svg")).toHaveLength(1);
      // The least a button may be, as "Not saved" is there: no wider, for a 960 px bar.
      expect(region.querySelector("p")?.className).toContain("h-7 w-6");
    },
  );

  it("says when a save fails, and when it no longer has, for the bar to make room (#2514)", () => {
    const { store, onFailed } = renderStatus("saving");
    expect(onFailed).toHaveBeenLastCalledWith(false);
    act(() => store.setState({ status: "error" }));
    expect(onFailed).toHaveBeenLastCalledWith(true);
    act(() => store.setState({ status: "saving" }));
    expect(onFailed).toHaveBeenLastCalledWith(false);
  });

  it("shows Not saved beside its mark with room, the same button without, its popover kept open (#2514)", () => {
    const { store, show } = renderStatus("saving");
    act(() => store.setState({ status: "error" }));
    const button = screen.getByRole("button", { name: "Not saved" });
    expect(within(button).getByText("Not saved").className).toBe("");
    // The colour is the mark's, not the words' (UI1).
    expect(button.querySelector("svg")?.getAttribute("class")).toContain("text-destructive-text");
    expect(button.className).not.toContain("text-destructive");
    act(() => button.click());

    show(false);
    expect(screen.getByRole("button", { name: "Not saved" })).toBe(button);
    expect(within(button).getByText("Not saved").className).toBe("sr-only");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    // As wide as the other two's mark: Undo and what follows it stay put (#2846).
    expect(button.className).toContain("h-7 w-6");
  });

  it("is a short Not saved button when a save failed, described by the message (#2447)", () => {
    const { store } = renderStatus("saving");
    const status = screen.getByRole("status");

    act(() => store.setState({ status: "error" }));
    const button = screen.getByRole("button", { name: "Not saved" });
    // The same live region, its words changed, so a screen reader reads the failure out.
    expect(screen.getByRole("status")).toBe(status);
    expect(status.getAttribute("data-status")).toBe("error");
    expect(status.textContent).toBe("Not savedNot saved. Webforge will try again.");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(described(button)).toBe("Not saved. Webforge will try again.");
  });

  it("shows the message on a click until it's dismissed, the focus kept on Not saved (#2447)", async () => {
    const { store } = renderStatus("saving");
    act(() => store.setState({ status: "error", failure: "stale-session" }));
    const button = screen.getByRole("button", { name: "Not saved" });
    act(() => button.focus());

    act(() => button.click());
    const popover = await screen.findByRole("dialog", { name: "Not saved" });
    expect(popover.textContent).toBe(NOT_OPEN);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(button);

    act(() => {
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  it("says why, by what stopped the save: an older version's copy, or another site (#1525, #2447)", () => {
    const { store } = renderStatus("saving");

    act(() => store.setState({ status: "error", failure: "no-copy" }));
    expect(described(screen.getByRole("button", { name: "Not saved" }))).toBe(
      "Not saved: Webforge couldn't keep a copy of this site as the older version saved it. Freeing some space on the disk may help. Webforge will try again.",
    );
    act(() => store.setState({ status: "error", failure: "stale-session" }));
    expect(described(screen.getByRole("button", { name: "Not saved" }))).toBe(NOT_OPEN);
    act(() => store.setState({ status: "error", failure: "unknown" }));
    expect(described(screen.getByRole("button", { name: "Not saved" }))).toBe(
      "Not saved. Webforge will try again.",
    );
  });
});
