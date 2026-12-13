// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { TooltipProvider } from "@webforge/editor-ui";
import { afterEach, describe, expect, it } from "vitest";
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

function renderStatus(status: Status) {
  const store = createStore<AutosaveState>()(() => ({ status }));
  render(
    <TooltipProvider>
      <SaveStatus status={store} />
    </TooltipProvider>,
  );
  return store;
}

describe("SaveStatus (P2, #1195)", () => {
  it("is its tick while the title bar is narrow, its words still read out and shown when wide", () => {
    renderStatus("saved");

    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Saved");
    // The words only for screen readers below 960 px, shown from there; the tick the other way.
    expect(screen.getByText("Saved").className).toBe("sr-only @min-[960px]/title-bar:not-sr-only");
    expect(status.querySelector("svg")?.getAttribute("class")).toContain(
      "@min-[960px]/title-bar:hidden",
    );
  });

  it("keeps its words, and no tick, while saving", () => {
    renderStatus("saving");

    expect(screen.getByText("Saving…").className).toBe("");
    expect(screen.getByRole("status").querySelector("svg")).toBeNull();
  });

  it("is a short Not saved button when a save failed, described by the message (#2447)", () => {
    const store = renderStatus("saving");
    const status = screen.getByRole("status");

    act(() => store.setState({ status: "error" }));
    const button = screen.getByRole("button", { name: "Not saved" });
    // The same live region, its words changed, so a screen reader reads the failure out.
    expect(screen.getByRole("status")).toBe(status);
    expect(status.getAttribute("data-status")).toBe("error");
    expect(status.textContent).toBe("Not savedNot saved. Webforge will try again.");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(described(button)).toBe("Not saved. Webforge will try again.");
    // The mark alone, still named, below 1280 px, where its words don't fit beside every control.
    expect(within(button).getByText("Not saved").className).toBe(
      "sr-only @min-[1280px]/title-bar:not-sr-only",
    );
  });

  it("shows the message on a click until it's dismissed, the focus kept on Not saved (#2447)", async () => {
    const store = renderStatus("saving");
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
    const store = renderStatus("saving");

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
