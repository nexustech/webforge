import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DisabledReasonText } from "@webforge/i18n";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OPEN_DIALOG } from "../../lib/open-dialogs.js";
import {
  Dialog,
  DialogCancel,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogTitle,
  dialogHasChanges,
  UnsavedChanges,
  useAskBeforeDiscarding,
  useUnsavedChanges,
} from "./dialog.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu.js";

afterEach(cleanup);

/** A dialog with one field, which counts as changed once it differs from where it started. */
function NameField() {
  const [name, setName] = useState("Home");
  useUnsavedChanges(name !== "Home");
  return <input aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} />;
}

/** Settings, opened from a button, with its own Cancel that closes it without asking. */
function Settings({ onClosed = () => {} }: { readonly onClosed?: () => void }) {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    onClosed();
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open Settings
      </button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (next) setOpen(true);
          else close();
        }}
      >
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Your settings.</DialogDescription>
          <NameField />
          <DropdownMenu>
            <DropdownMenuTrigger>More</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>Reset</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button type="button" onClick={close}>
            Cancel
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}

const setup = async (onClosed?: () => void) => {
  // The dialog makes what's outside it take no pointer events, as a modal dialog does.
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  render(<Settings {...(onClosed === undefined ? {} : { onClosed })} />);
  await user.click(screen.getByRole("button", { name: "Open Settings" }));
  return user;
};
const dialog = () => screen.queryByRole("dialog", { name: "Settings" });
const question = () => screen.queryByRole("alertdialog", { name: "Discard your changes?" });
const outside = () => {
  const overlay = document.querySelector('[data-slot="dialog-overlay"]');
  if (!(overlay instanceof HTMLElement)) throw new Error("no overlay");
  return overlay;
};

it("keeps the mark the command keys and macOS's menu bar find it by, whatever its caller gives (#3253)", () => {
  render(
    <Dialog open>
      <DialogContent data-slot="tabs">
        <DialogTitle>Theme Studio</DialogTitle>
        <DialogDescription>Your theme.</DialogDescription>
      </DialogContent>
    </Dialog>,
  );
  expect(document.querySelector(OPEN_DIALOG)).toBe(screen.getByRole("dialog"));
});

describe("a dialog with unsaved changes (#1439)", () => {
  describe("with nothing changed", () => {
    it("closes on a click outside", async () => {
      const user = await setup();
      await user.click(outside());
      expect(dialog()).toBeNull();
      expect(question()).toBeNull();
    });

    it("closes on Esc", async () => {
      const user = await setup();
      await user.keyboard("{Escape}");
      expect(dialog()).toBeNull();
      expect(question()).toBeNull();
    });

    it("closes on its X", async () => {
      const user = await setup();
      await user.click(screen.getByRole("button", { name: "Close" }));
      expect(dialog()).toBeNull();
    });

    it("counts a field changed back to where it started as unchanged", async () => {
      const user = await setup();
      const name = screen.getByRole("textbox", { name: "Name" });
      await user.type(name, "s");
      await user.type(name, "{Backspace}");
      await user.keyboard("{Escape}");
      expect(dialog()).toBeNull();
      expect(question()).toBeNull();
    });
  });

  describe("with a change", () => {
    it("stays open on a click outside, without asking", async () => {
      const user = await setup();
      await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
      await user.click(outside());
      expect(dialog()).not.toBeNull();
      expect(question()).toBeNull();
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe(
        "Homepage",
      );
    });

    it("asks on Esc, Keep Editing first and focused, and Keep Editing goes back to the field", async () => {
      const closed = vi.fn();
      const user = await setup(closed);
      const name = screen.getByRole("textbox", { name: "Name" });
      await user.type(name, "page");
      await user.keyboard("{Escape}");
      const asked = question();
      expect(asked).not.toBeNull();
      const buttons = screen.getAllByRole("button").filter((each) => asked?.contains(each));
      expect(buttons.map((each) => each.textContent)).toEqual(["Keep Editing", "Discard"]);
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep Editing" }));

      await user.click(screen.getByRole("button", { name: "Keep Editing" }));
      expect(question()).toBeNull();
      expect(dialog()).not.toBeNull();
      expect((name as HTMLInputElement).value).toBe("Homepage");
      expect(document.activeElement).toBe(name);
      expect(closed).not.toHaveBeenCalled();
    });

    it("asks on its X, and Discard closes it", async () => {
      const closed = vi.fn();
      const user = await setup(closed);
      await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
      await user.click(screen.getByRole("button", { name: "Close" }));
      expect(question()).not.toBeNull();
      await user.click(screen.getByRole("button", { name: "Discard" }));
      expect(question()).toBeNull();
      expect(dialog()).toBeNull();
      expect(closed).toHaveBeenCalledOnce();
    });

    it("keeps editing on Esc pressed in the question", async () => {
      const user = await setup();
      await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
      await user.keyboard("{Escape}");
      expect(question()).not.toBeNull();
      await user.keyboard("{Escape}");
      expect(question()).toBeNull();
      expect(dialog()).not.toBeNull();
    });

    it("closes on its own Cancel without asking", async () => {
      const closed = vi.fn();
      const user = await setup(closed);
      await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(question()).toBeNull();
      expect(dialog()).toBeNull();
      expect(closed).toHaveBeenCalledOnce();
    });

    it("asks on Esc pressed straight after the change, in the same act", async () => {
      await setup();
      const name = screen.getByRole("textbox", { name: "Name" });
      act(() => {
        fireEvent.change(name, { target: { value: "Homepage" } });
        fireEvent.keyDown(name, { key: "Escape" });
      });
      expect(question()).not.toBeNull();
      // Under the question, hidden from the rest while it asks.
      expect(document.querySelector('[data-slot="dialog-content"]')).not.toBeNull();
    });

    it("closes only a menu open inside it on Esc, without asking", async () => {
      const user = await setup();
      await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
      await user.click(screen.getByRole("button", { name: "More" }));
      expect(screen.queryByRole("menu")).not.toBeNull();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("menu")).toBeNull();
      expect(question()).toBeNull();
      expect(dialog()).not.toBeNull();
    });
  });

  it("still asks the next time when a dialog stays open after Discard (busy applying)", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const closing = vi.fn();
    render(
      <Dialog open onOpenChange={closing}>
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Your settings.</DialogDescription>
          <NameField />
        </DialogContent>
      </Dialog>,
    );
    await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(closing).toHaveBeenCalledWith(false);
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
    expect(closing).toHaveBeenCalledOnce();
  });

  it("takes the question away when the dialog closes meanwhile, as its save is done (#3162)", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const dialog = (open: boolean) => (
      <Dialog open={open} onOpenChange={() => undefined}>
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Your settings.</DialogDescription>
          <NameField />
        </DialogContent>
      </Dialog>
    );
    const { rerender } = render(dialog(false));
    rerender(dialog(true));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();

    rerender(dialog(false));
    expect(question()).toBeNull();
    // Nor is it there the next time.
    rerender(dialog(true));
    expect(question()).toBeNull();
  });

  it("counts a change from any part of the dialog, not only the last to report", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    function TwoParts() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription>Your settings.</DialogDescription>
            <NameField />
            <UnsavedChanges changed={false} />
          </DialogContent>
        </Dialog>
      );
    }
    render(<TwoParts />);
    await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
  });

  it("asks a part's own question, unless the person has changes of their own too (#3155)", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const own = { title: "Discard the draft?", description: "It isn't used." };
    function WithDraft() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription>Your settings.</DialogDescription>
            <NameField />
            <UnsavedChanges changed question={own} />
          </DialogContent>
        </Dialog>
      );
    }
    render(<WithDraft />);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog", { name: own.title }).textContent).toBe(
      "Discard the draft?It isn't used.Keep EditingDiscard",
    );
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
  });
});

/** A step of a dialog: a field, and Back, which asks first when the field changed. */
function NameStep({ onBack }: { readonly onBack: () => void }) {
  const ask = useAskBeforeDiscarding();
  return (
    <>
      <NameField />
      <button type="button" onClick={() => ask(onBack)}>
        Back
      </button>
    </>
  );
}

/** Publish's shape (#1456): a list, and a form drawn in its place as a step of the same dialog. */
function Steps({ onClosed }: { readonly onClosed: () => void }) {
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        setOpen(false);
        onClosed();
      }}
    >
      <DialogContent>
        <DialogTitle>{editing ? "Name" : "List"}</DialogTitle>
        <DialogDescription>Steps.</DialogDescription>
        {editing ? (
          <NameStep onBack={() => setEditing(false)} />
        ) : (
          <button type="button" onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}

describe("leaving a step of a dialog (#1456)", () => {
  const setupSteps = async () => {
    const onClosed = vi.fn();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(<Steps onClosed={onClosed} />);
    await user.click(screen.getByRole("button", { name: "Edit" }));
    return { user, onClosed };
  };

  it("goes back at once with nothing changed", async () => {
    const { user, onClosed } = await setupSteps();

    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(question()).toBeNull();
    expect(screen.getByRole("dialog", { name: "List" })).toBeTruthy();
    expect(onClosed).not.toHaveBeenCalled();
  });

  it("asks first with a change, and Keep Editing stays on the step", async () => {
    const { user } = await setupSteps();
    await user.type(screen.getByRole("textbox", { name: "Name" }), " page");

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(question()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));

    expect(question()).toBeNull();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveProperty("value", "Home page");
  });

  it("goes back on Discard, leaving the dialog open, and then closes without asking", async () => {
    const { user, onClosed } = await setupSteps();
    await user.type(screen.getByRole("textbox", { name: "Name" }), " page");

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(screen.getByRole("dialog", { name: "List" })).toBeTruthy();
    expect(onClosed).not.toHaveBeenCalled();
    // The step's changes went with it: Esc on the list closes the dialog at once.
    await user.keyboard("{Escape}");
    expect(question()).toBeNull();
    expect(onClosed).toHaveBeenCalledOnce();
  });

  it("asks before Esc on the step closes the whole dialog", async () => {
    const { user, onClosed } = await setupSteps();
    await user.type(screen.getByRole("textbox", { name: "Name" }), " page");

    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(onClosed).toHaveBeenCalledOnce();
  });

  it("goes back at once outside a dialog", async () => {
    const onBack = vi.fn();
    render(<NameStep onBack={onBack} />);

    fireEvent.click(screen.getByRole("button", { name: "Back" }));

    expect(onBack).toHaveBeenCalledOnce();
  });
});

describe("a dialog's way out (#1444)", () => {
  /** A dialog with a field, its own Cancel and Close, as a footer draws them. */
  function WithWayOut({
    onCancel,
    onClosed,
  }: {
    readonly onCancel: () => void;
    readonly onClosed: () => void;
  }) {
    const [open, setOpen] = useState(true);
    return (
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) onClosed();
        }}
      >
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Your settings.</DialogDescription>
          <NameField />
          <DialogCancel
            onClick={() => {
              setOpen(false);
              onCancel();
            }}
          />
          <DialogCloseButton />
        </DialogContent>
      </Dialog>
    );
  }

  it("Cancel is the filled grey, named Cancel, and closes a changed dialog without asking", async () => {
    const onCancel = vi.fn();
    const onClosed = vi.fn();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(<WithWayOut onCancel={onCancel} onClosed={onClosed} />);
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel.dataset.variant).toBe("secondary");
    expect(cancel.dataset.wayOut).toBe("");
    await user.type(screen.getByRole("textbox", { name: "Name" }), "page");
    await user.click(cancel);
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onClosed).not.toHaveBeenCalled();
    expect(question()).toBeNull();
    expect(dialog()).toBeNull();
  });

  it("Close is the filled grey too, and closes the dialog through its own onOpenChange", async () => {
    const onClosed = vi.fn();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(<WithWayOut onCancel={vi.fn()} onClosed={onClosed} />);
    const close = screen
      .getAllByRole("button", { name: "Close" })
      .find((button) => button.dataset.wayOut !== undefined);
    expect(close?.dataset.variant).toBe("secondary");
    if (close === undefined) throw new Error("no Close");
    await user.click(close);
    expect(onClosed).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
  });
});

describe("the X's tooltip (UI rules §8.4, #1743)", () => {
  const x = () => screen.getByRole("button", { name: "Close" });
  /** The X's name and its key, as the menus write Esc on this system. */
  const NAMED = /^Close \((Esc|⎋)\)$/;

  it("names the X and its key on pointing at it", async () => {
    const user = await setup();
    await user.hover(x());
    expect((await screen.findByRole("tooltip")).textContent).toMatch(NAMED);
  });

  it("names it on the keyboard's focus too", async () => {
    const user = await setup();
    // The X is the last stop in the dialog, so Shift+Tab from the field reaches it.
    screen.getByRole("textbox", { name: "Name" }).focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(x());
    expect((await screen.findByRole("tooltip")).textContent).toMatch(NAMED);
  });

  it("shows none as the dialog opens with its focus on a field", async () => {
    await setup();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("shows none as a dialog opens with its first focus on the X, then shows it on pointing (#1731)", async () => {
    // Nothing to focus but the X: Radix gives it the first focus, opened from the keyboard.
    function Notice() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open Notice
          </button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogTitle>Notice</DialogTitle>
              <DialogDescription>Nothing to do here.</DialogDescription>
            </DialogContent>
          </Dialog>
        </>
      );
    }
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(<Notice />);
    screen.getByRole("button", { name: "Open Notice" }).focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(x());
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(screen.queryByRole("tooltip")).toBeNull();

    await user.hover(x());
    expect((await screen.findByRole("tooltip")).textContent).toMatch(NAMED);
  });

  it("closes on the first Esc and leaves the dialog open; the second Esc closes the dialog", async () => {
    const user = await setup();
    await user.hover(x());
    await screen.findByRole("tooltip");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(dialog()).not.toBeNull();
    await user.keyboard("{Escape}");
    expect(dialog()).toBeNull();
  });
});

describe("a dialog held while main answers (#3162)", () => {
  const held = "Waiting: answer it first." as DisabledReasonText;

  function Held({ hold, onClosed }: { readonly hold: boolean; readonly onClosed: () => void }) {
    return (
      <Dialog open held={hold && held} onOpenChange={onClosed}>
        <DialogContent>
          <DialogTitle>New Site</DialogTitle>
          <DialogDescription>A site.</DialogDescription>
          <NameField />
          <DialogCancel onClick={onClosed} />
        </DialogContent>
      </Dialog>
    );
  }

  it("closes by none of its ways out and asks nothing, changed or not, until it's free", async () => {
    const onClosed = vi.fn();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const { rerender } = render(<Held hold={true} onClosed={onClosed} />);
    const leave = async () => {
      await user.keyboard("{Escape}");
      await user.click(screen.getByRole("button", { name: "Close" }));
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      fireEvent.pointerDown(document.body);
      fireEvent.click(document.body);
    };

    await leave();
    await user.type(screen.getByRole("textbox", { name: "Name" }), " page");
    await leave();
    expect(onClosed).not.toHaveBeenCalled();
    expect(question()).toBeNull();
    for (const name of ["Close", "Cancel"]) {
      expect(screen.getByRole("button", { name }).getAttribute("aria-disabled")).toBe("true");
    }

    rerender(<Held hold={false} onClosed={onClosed} />);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClosed).toHaveBeenCalledOnce();
  });

  it("says why on its X", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(<Held hold={true} onClosed={vi.fn()} />);
    await user.hover(screen.getByRole("button", { name: "Close" }));
    expect((await screen.findByRole("tooltip")).textContent).toContain(held);
  });
});

describe("whether an open dialog has changes, as the window closes (#3244)", () => {
  const name = () => screen.getByRole("textbox", { name: "Name" });

  it("has some once a field is changed, until it's changed back or the dialog is discarded", async () => {
    const user = await setup();
    expect(dialogHasChanges()).toBe(false);
    await user.type(name(), "s");
    expect(dialogHasChanges()).toBe(true);
    await user.type(name(), "{Backspace}");
    expect(dialogHasChanges()).toBe(false);

    await user.type(name(), "s");
    await user.keyboard("{Escape}");
    // The question is up over them: they're still there to lose.
    expect(dialogHasChanges()).toBe(true);
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(dialogHasChanges()).toBe(false);
  });

  it("has none once its own Save or Cancel has closed it, still in the page or not", async () => {
    const shown = (open: boolean) => (
      <Dialog open={open}>
        {/* Beside the content, so it goes on reporting, as a dialog fading out does. */}
        <UnsavedChanges changed />
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Your settings.</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    const { rerender, unmount } = render(shown(true));
    expect(dialogHasChanges()).toBe(true);
    rerender(shown(false));
    expect(dialogHasChanges()).toBe(false);
    rerender(shown(true));
    expect(dialogHasChanges()).toBe(true);
    unmount();
    expect(dialogHasChanges()).toBe(false);
  });

  it("counts any dialog of several, and no change kept on closing", () => {
    const one = (title: string, part: "changed" | "kept" | "plain") => (
      <Dialog open>
        <DialogContent>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>One of two.</DialogDescription>
          <UnsavedChanges changed={part !== "plain"} keptOnClose={part === "kept"} />
        </DialogContent>
      </Dialog>
    );
    const { rerender } = render(
      <>
        {one("First", "kept")}
        {one("Second", "plain")}
      </>,
    );
    expect(dialogHasChanges()).toBe(false);
    rerender(
      <>
        {one("First", "changed")}
        {one("Second", "plain")}
      </>,
    );
    expect(dialogHasChanges()).toBe(true);
  });

  it("still asks on Esc about changes kept on closing, which it would take back", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(
      <Dialog open onOpenChange={() => undefined}>
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Your settings.</DialogDescription>
          <UnsavedChanges changed keptOnClose />
        </DialogContent>
      </Dialog>,
    );
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
  });

  it("leaves out a dialog main is acting on, until it's free again", () => {
    const shown = (hold: boolean) => (
      <Dialog open held={hold && ("Making your site." as DisabledReasonText)}>
        <DialogContent>
          <DialogTitle>New Site</DialogTitle>
          <DialogDescription>A site.</DialogDescription>
          <UnsavedChanges changed />
        </DialogContent>
      </Dialog>
    );
    const { rerender } = render(shown(true));
    expect(dialogHasChanges()).toBe(false);
    rerender(shown(false));
    expect(dialogHasChanges()).toBe(true);
  });

  it("has none once a dialog has failed to draw", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const Fails = ({ now }: { readonly now: boolean }) => {
      if (now) throw new Error("no");
      return <UnsavedChanges changed />;
    };
    const shown = (now: boolean) => (
      <Dialog open>
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Your settings.</DialogDescription>
          <Fails now={now} />
        </DialogContent>
      </Dialog>
    );
    const { rerender } = render(shown(false));
    expect(dialogHasChanges()).toBe(true);
    expect(() => rerender(shown(true))).toThrow("no");
    expect(dialogHasChanges()).toBe(false);
    logged.mockRestore();
  });
});
