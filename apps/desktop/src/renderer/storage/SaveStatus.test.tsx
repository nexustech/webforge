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
  return { store };
}

describe("SaveStatus (P2, #1195)", () => {
  it.each([
    ["saved", "Saved", "Saving…"],
    ["saving", "Saving…", "Saved"],
  ] as const)("keeps %s in words as wide as the others (#2515, UR-16)", (status, label, other) => {
    renderStatus(status);

    const region = screen.getByRole("status");
    expect(region.textContent).toBe(label);
    expect(region.querySelector("svg")).toBeNull();
    // Room for all three, so neither an edit nor a failed save moves anything beside it. That
    // they come out as wide is undo-history.spec.ts's.
    const rooms = [...region.querySelectorAll<HTMLElement>("[data-room]")];
    expect(rooms.map((room) => room.dataset.room)).toEqual(["Not saved", other]);
    // Readable on the second row, where muted text isn't.
    expect(screen.getByText(label).closest(".text-muted-foreground")).toBeNull();
  });

  it("shows Not saved beside its mark, the colour the mark's, not the words' (#2514, UI1)", () => {
    renderStatus("error");
    const button = screen.getByRole("button", { name: "Not saved" });
    expect(within(button).getByText("Not saved").className).toBe("");
    expect(button.querySelector("svg")?.getAttribute("class")).toContain("text-destructive-text");
    expect(button.className).not.toContain("text-destructive");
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

  it.each([
    [
      "no-site",
      "Your last changes weren't saved: this site is no longer open. Open it again to carry on.",
    ],
    [
      "read-only",
      "Your changes aren't being saved: this site's file is read-only. Make a note of what you've changed, as it will be lost. Then close the site, allow changes to its file and open it again.",
    ],
    [
      "invalid",
      "One of your latest changes can't be saved, so nothing since it is either. Undo until this says Saved. If it happens again, report it from Help › Report a Problem.",
    ],
  ] as const)("says why a save was refused, and what to do: %s (#2468)", (failure, says) => {
    const { store } = renderStatus("saving");
    act(() => store.setState({ status: "error", failure }));
    expect(described(screen.getByRole("button", { name: "Not saved" }))).toBe(says);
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
