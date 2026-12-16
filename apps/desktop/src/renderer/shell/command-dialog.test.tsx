// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLoaded } from "../editor/use-loaded.js";
import { registerCommandDialog, useEachOpen } from "./command-dialog.js";
import { COMMAND_IDS } from "./command-ids.js";
import { createCommandRegistry } from "./commands.js";
import { createDialogRequest } from "./dialog-request.js";
import { createWindowDialogs, WindowDialogs } from "./window-dialogs.js";

afterEach(cleanup);

/** The window's commands and dialogs, the dialogs drawn. */
function setUp() {
  const ctx = { commands: createCommandRegistry(), windowDialogs: createWindowDialogs() };
  render(<WindowDialogs registry={ctx.windowDialogs} />);
  return ctx;
}

/** A dialog that says whether it's open, with its Cancel. */
const about = ({ open, close }: { readonly open: boolean; readonly close: () => void }) =>
  open ? (
    <button type="button" onClick={close}>
      About is open
    </button>
  ) : null;

describe("a command that opens a dialog (#2007)", () => {
  it("registers the dialog and its command; the command opens it and its Cancel closes it", () => {
    const ctx = setUp();
    act(() => {
      registerCommandDialog(ctx, {
        id: "about",
        command: { id: COMMAND_IDS.about, label: "About", menu: "help" },
        render: about,
      });
    });
    expect(ctx.commands.get(COMMAND_IDS.about)?.label).toBe("About");
    expect(ctx.windowDialogs.list().map((dialog) => dialog.id)).toEqual(["about"]);
    expect(screen.queryByText("About is open")).toBeNull();

    act(() => void ctx.commands.run(COMMAND_IDS.about));
    expect(screen.getByText("About is open")).toBeDefined();
    act(() => screen.getByText("About is open").click());
    expect(screen.queryByText("About is open")).toBeNull();
  });

  it("closes through the dialog's close, as its error's message does", () => {
    const ctx = setUp();
    const request = createDialogRequest();
    act(() => {
      registerCommandDialog(ctx, {
        id: "about",
        command: { id: COMMAND_IDS.about, label: "About" },
        render: about,
        request,
      });
    });
    act(() => request.open());
    expect(screen.getByText("About is open")).toBeDefined();

    act(() => ctx.windowDialogs.list()[0]?.close());
    expect(request.current()).toBeNull();
    expect(screen.queryByText("About is open")).toBeNull();
  });

  it("opens and closes as the dialog's onOpenChange says", () => {
    const ctx = setUp();
    const request = createDialogRequest();
    let change: (open: boolean) => void = () => undefined;
    act(() => {
      registerCommandDialog(ctx, {
        id: "about",
        command: { id: COMMAND_IDS.about, label: "About" },
        render: ({ open, onOpenChange }) => {
          change = onOpenChange;
          return open ? <p>About is open</p> : null;
        },
        request,
      });
    });
    act(() => change(true));
    expect(screen.getByText("About is open")).toBeDefined();
    act(() => change(false));
    expect(request.current()).toBeNull();
    expect(screen.queryByText("About is open")).toBeNull();
  });

  it("reads again each time it's opened, its command run again while it's open included", async () => {
    const ctx = setUp();
    const read = vi.fn(async () => "Read");
    function Reading({ opened }: { readonly opened: object | null }) {
      const [said, setSaid] = useState("Nothing said");
      useEachOpen(opened, () => setSaid("Nothing said"));
      const loaded = useLoaded(opened === null ? undefined : [opened], read, { context: "test" });
      return opened === null ? null : (
        <>
          <p>{loaded.status === "ready" ? loaded.value : "Reading"}</p>
          <button type="button" onClick={() => setSaid("Said")}>
            {said}
          </button>
        </>
      );
    }
    act(() => {
      registerCommandDialog(ctx, {
        id: "about",
        command: { id: COMMAND_IDS.about, label: "About" },
        render: ({ opened }) => <Reading opened={opened} />,
      });
    });
    await act(async () => {
      await ctx.commands.run(COMMAND_IDS.about);
    });
    expect(await screen.findByText("Read")).toBeDefined();
    act(() => screen.getByRole("button", { name: "Nothing said" }).click());
    expect(screen.getByRole("button", { name: "Said" })).toBeDefined();
    await act(async () => {
      await ctx.commands.run(COMMAND_IDS.about);
    });
    expect(read).toHaveBeenCalledTimes(2);
    // What the opening before said is gone.
    expect(screen.getByRole("button", { name: "Nothing said" })).toBeDefined();
  });

  it("takes both away with its one remover, and registers again after (StrictMode)", () => {
    const ctx = setUp();
    const register = () =>
      registerCommandDialog(ctx, {
        id: "about",
        command: { id: COMMAND_IDS.about, label: "About" },
        render: about,
      });
    let remove: () => void = () => undefined;
    act(() => {
      remove = register();
    });
    act(() => remove());
    expect(ctx.commands.get(COMMAND_IDS.about)).toBeUndefined();
    expect(ctx.windowDialogs.list()).toEqual([]);

    act(() => {
      remove = register();
    });
    act(() => void ctx.commands.run(COMMAND_IDS.about));
    expect(screen.getByText("About is open")).toBeDefined();
  });
});
