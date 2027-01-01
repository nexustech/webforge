// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Toaster, toast, UNTIL_CLOSED, whenOffToasts } from "@webforge/editor-ui";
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
    whenOff: whenOffToasts,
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

  it("stays while the pointer is on another notice, and closes as it leaves", async () => {
    const { rename } = deletedTeam();
    act(() => void toast("It stays", UNTIL_CLOSED));
    pass(50);
    const notices = document.querySelector("[data-sonner-toaster]") as Element;
    fireEvent.mouseEnter(notices);
    rename("Rise");
    pass(60_000);
    pass(250);
    expect(titles()).toEqual(["It stays", "Deleted Section"]);

    // What watches for it hears in a microtask.
    await act(async () => void fireEvent.mouseLeave(notices));
    pass(50);
    pass(250);
    expect(titles()).toEqual(["It stays"]);
  });

  it("undoes nothing once its time is over and steps follow, and says so, from under the focus", () => {
    const { session, rename } = deletedTeam();
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => undo.focus());
    for (const name of ["Rise", "Rise & Shine"]) rename(name);
    pass(UNDO_TOAST_DURATION_MS);
    pass(250);
    expect(titles()).toEqual(["Deleted Section"]);

    act(() => undo.click());
    pass(50);
    pass(250);
    expect(session.history.state.getState().cursor).toBe(3);
    expect(titles()).toEqual([
      "Other changes have been made since, so this wasn't undone. To go back, click a step in Undo History.",
    ]);
  });

  it("leaves the notice that replaced it when the person leaves the notices", async () => {
    const { session } = deletedTeam();
    act(() => void toast("It stays", UNTIL_CLOSED));
    const change = (name: string) => {
      act(() =>
        session.edit(
          "props",
          `Named ${name}`,
          (draft) => {
            draft.settings.general.name = name;
          },
          { announce: { message: `Named ${name}`, id: "theme-look:Button" } },
        ),
      );
      pass(50);
    };
    change("Rise");
    const notices = document.querySelector("[data-sonner-toaster]") as Element;
    fireEvent.mouseEnter(notices);
    pass(UNDO_TOAST_DURATION_MS);
    change("Rise & Shine");
    await act(async () => void fireEvent.mouseLeave(notices));
    pass(50);
    pass(250);
    expect(titles()).toContain("Named Rise & Shine");
  });

  it("still takes back the steps since within its time", () => {
    const { session, rename } = deletedTeam();
    rename("Rise");
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(session.history.state.getState().cursor).toBe(0);
  });
});
