// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLoaded } from "../editor/use-loaded.js";
import { registerCommandDialog, useOpeningState } from "./command-dialog.js";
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
      const [said, setSaid] = useOpeningState<string>(opened);
      const loaded = useLoaded(opened === null ? undefined : [opened], read, { context: "test" });
      return opened === null ? null : (
        <>
          <p>{loaded.status === "ready" ? loaded.value : "Reading"}</p>
          <button type="button" onClick={() => setSaid("Said")}>
            {said ?? "Nothing said"}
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

  describe("what an action answered, in its own opening only (#2528)", () => {
    /** A dialog whose button's answer comes when the test says. */
    function setUpHeld(strict = false) {
      const ctx = { commands: createCommandRegistry(), windowDialogs: createWindowDialogs() };
      const request = createDialogRequest();
      const answers: Array<() => void> = [];
      function Acting({ opened }: { readonly opened: object | null }) {
        const [said, setSaid] = useOpeningState<string>(opened);
        return opened === null ? null : (
          <button
            type="button"
            onClick={() => {
              const n = answers.length + 1;
              answers.push(() => setSaid(n === 1 ? "Saved" : `Saved ${n}`));
            }}
          >
            {said ?? "Nothing said"}
          </button>
        );
      }
      act(() => {
        registerCommandDialog(ctx, {
          id: "about",
          command: { id: COMMAND_IDS.about, label: "About" },
          render: ({ opened }) => <Acting opened={opened} />,
          request,
        });
      });
      render(
        strict ? (
          <StrictMode>
            <WindowDialogs registry={ctx.windowDialogs} />
          </StrictMode>
        ) : (
          <WindowDialogs registry={ctx.windowDialogs} />
        ),
      );
      const run = () => act(() => ctx.commands.run(COMMAND_IDS.about));
      const press = () => act(() => screen.getByRole("button").click());
      const answer = () => act(() => answers.shift()?.());
      const answerLatest = () => act(() => answers.pop()?.());
      const close = () => act(() => request.close());
      return { run, press, answer, answerLatest, close };
    }

    it("says it in the opening it was asked in", () => {
      const { run, press, answer } = setUpHeld();
      run();
      press();
      answer();
      expect(screen.getByRole("button", { name: "Saved" })).toBeDefined();
    });

    it("says it in StrictMode's double draw too", () => {
      const { run, press, answer } = setUpHeld(true);
      run();
      press();
      answer();
      expect(screen.getByRole("button", { name: "Saved" })).toBeDefined();
    });

    it("says nothing in the next opening of an answer that comes after a close", () => {
      const { run, press, answer, close } = setUpHeld();
      run();
      press();
      close();
      run();
      answer();
      expect(screen.getByRole("button", { name: "Nothing said" })).toBeDefined();
    });

    it("keeps what was said as the dialog closes, for its fade, and nothing after", () => {
      function Probe({ opened, says }: { readonly opened: object | null; readonly says: string }) {
        const [said, setSaid] = useOpeningState<string>(opened);
        return (
          <button type="button" onClick={() => setSaid(says)}>
            {said ?? "Nothing said"}
          </button>
        );
      }
      const { rerender } = render(<Probe opened={{}} says="Saved" />);
      act(() => screen.getByRole("button").click());

      rerender(<Probe opened={null} says="Saved while closed" />);
      expect(screen.getByRole("button", { name: "Saved" })).toBeDefined();
      // An answer that comes while it's closed keeps nothing: the fade still shows the last one's.
      act(() => screen.getByRole("button").click());
      expect(screen.getByRole("button", { name: "Saved" })).toBeDefined();

      rerender(<Probe opened={{}} says="Saved" />);
      expect(screen.getByRole("button", { name: "Nothing said" })).toBeDefined();
    });

    it("keeps what the next opening said when a late answer comes after it", () => {
      const { run, press, answer, answerLatest, close } = setUpHeld();
      run();
      press();
      close();
      run();
      press();
      answerLatest();
      expect(screen.getByRole("button", { name: "Saved 2" })).toBeDefined();

      answer();

      expect(screen.getByRole("button", { name: "Saved 2" })).toBeDefined();
    });

    it("says nothing once its command is run again while it's open, nor of a late answer", () => {
      const { run, press, answer } = setUpHeld();
      run();
      press();
      answer();
      press();
      run();
      expect(screen.getByRole("button", { name: "Nothing said" })).toBeDefined();
      answer();
      expect(screen.getByRole("button", { name: "Nothing said" })).toBeDefined();
    });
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
