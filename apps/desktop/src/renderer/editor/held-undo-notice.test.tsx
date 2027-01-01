// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { onToasts, Toaster, toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ownDrawingsForTest, sessionWith } from "../testing/fixtures.js";
import { linkedSite } from "../testing/linked-site.js";
import { deleteSelected } from "./bulk-layers.js";
import { installStepNotices } from "./lost-links-notice.js";
import { UNDO_TOAST_DURATION_MS } from "./undo-toasts.js";

// A delete's Undo behind a notice that stays, in the app's own Toaster (#2873): Sonner, as patched,
// stops its time there, and its Undo takes back every step since.

let stop: () => void = () => undefined;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  stop();
  cleanup();
  vi.useRealTimers();
});

const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

/** A window with its notices, *Team* just deleted in it. */
function deletedTeam() {
  const session = sessionWith(linkedSite());
  render(<Toaster theme="light" />);
  stop = installStepNotices(session, ownDrawingsForTest(session), {
    show: (message, options) => toast(message, options),
    dismiss: (id) => toast.dismiss(id),
    inUse: onToasts,
  });
  const remove = (id: string) => {
    act(() => {
      session.select(id);
      deleteSelected(session);
    });
    pass(50);
  };
  const rename = (name: string) => {
    act(() =>
      session.edit("props", `Named ${name}`, (draft) => {
        draft.settings.general.name = name;
      }),
    );
    // A notice closes on the next frame, then fades out.
    pass(50);
    pass(250);
  };
  remove("team");
  return { session, remove, rename };
}
const titles = () =>
  [...document.querySelectorAll("[data-sonner-toast] [data-title]")].map(
    (each) => each.textContent,
  );

describe("a delete's Undo behind a notice that stays", () => {
  it("closes once its time is over, when its step isn't the newest", () => {
    const { remove } = deletedTeam();
    remove("prices");
    expect(titles()).toHaveLength(2);
    pass(UNDO_TOAST_DURATION_MS);
    pass(50);
    pass(250);
    // The links' own is left, with nothing behind it to come back.
    expect(titles()).toEqual(["Deleted Section"]);
    expect(screen.getByText(/^6 links no longer go/)).toBeDefined();
  });

  it("is kept past its time while its step is the newest, and closes at the next one", () => {
    const { session, rename } = deletedTeam();
    act(() => void toast("It stays", UNTIL_CLOSED));
    pass(60_000);
    expect(titles()).toContain("Deleted Section");

    rename("Rise");
    expect(titles()).toEqual(["It stays"]);
    expect(session.history.state.getState().cursor).toBe(2);
  });

  it("isn't closed under the person's focus, and goes in its time after they leave it", () => {
    const { rename } = deletedTeam();
    rename("Rise");
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => undo.focus());
    pass(60_000);
    pass(50);
    pass(250);
    expect(titles()).toEqual(["Deleted Section"]);

    act(() => undo.blur());
    pass(UNDO_TOAST_DURATION_MS + 1000);
    pass(250);
    expect(titles()).toEqual([]);
  });
});
