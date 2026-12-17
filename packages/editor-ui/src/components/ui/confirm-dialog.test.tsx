import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog, type ConfirmDialogProps } from "./confirm-dialog.js";

afterEach(cleanup);

type Answers = Pick<ConfirmDialogProps, "onConfirm" | "onCancel">;

/** A caller that closes the dialog on either answer, as every caller does. */
function Asking({
  onConfirm,
  onCancel,
  ...props
}: Partial<Omit<ConfirmDialogProps, "open">> & Answers) {
  const [open, setOpen] = useState(true);
  return (
    <ConfirmDialog
      title="Delete Page “About”?"
      description="Links to it will stop working."
      confirm="Delete Page"
      cancel="Cancel"
      {...props}
      open={open}
      onConfirm={() => {
        onConfirm();
        setOpen(false);
      }}
      onCancel={() => {
        onCancel();
        setOpen(false);
      }}
    />
  );
}

const answers = () => ({ onConfirm: vi.fn(), onCancel: vi.fn() });

const buttons = () =>
  within(screen.getByRole("alertdialog"))
    .getAllByRole("button")
    .map((button) => button.textContent);

describe("ConfirmDialog", () => {
  it("asks with Cancel then the action, Cancel focused, and the description read with it", () => {
    render(<Asking {...answers()} />);
    const dialog = screen.getByRole("alertdialog", { name: "Delete Page “About”?" });
    expect(dialog.getAttribute("aria-describedby")).not.toBeNull();
    expect(
      document.getElementById(dialog.getAttribute("aria-describedby") ?? "")?.textContent,
    ).toBe("Links to it will stop working.");
    expect(buttons()).toEqual(["Cancel", "Delete Page"]);
    expect(document.activeElement?.textContent).toBe("Cancel");
  });

  it("is the ordinary button unless destructive, which is red", () => {
    const { rerender } = render(<Asking {...answers()} />);
    const action = () => screen.getByRole("button", { name: "Delete Page" });
    expect(action().dataset.variant).toBe("default");
    rerender(<Asking {...answers()} destructive />);
    expect(action().dataset.variant).toBe("destructive");
  });

  it("confirms with the action alone: onCancel isn't called as it closes", async () => {
    const user = userEvent.setup();
    const { onConfirm, onCancel } = answers();
    render(<Asking onConfirm={onConfirm} onCancel={onCancel} />);
    await user.click(screen.getByRole("button", { name: "Delete Page" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("leaves it to the caller to close: confirmed, it stays open until `open` is false", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Delete?"
        description="Gone."
        confirm="Delete"
        cancel="Cancel"
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("cancels with Cancel and with Esc, and does nothing on a click outside", async () => {
    const user = userEvent.setup();
    for (const leave of ["button", "escape"] as const) {
      const { onConfirm, onCancel } = answers();
      const { unmount } = render(<Asking onConfirm={onConfirm} onCancel={onCancel} />);
      if (leave === "button") await user.click(screen.getByRole("button", { name: "Cancel" }));
      else await user.keyboard("{Escape}");
      expect(onCancel, leave).toHaveBeenCalledOnce();
      expect(onConfirm, leave).not.toHaveBeenCalled();
      expect(screen.queryByRole("alertdialog"), leave).toBeNull();
      unmount();
    }
    const { onConfirm, onCancel } = answers();
    render(<Asking onConfirm={onConfirm} onCancel={onCancel} />);
    const overlay = document.querySelector("[data-slot='alert-dialog-overlay']");
    if (overlay === null) throw new Error("no overlay");
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("puts a second answer before Cancel, quieter, and calls only its own", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { onConfirm, onCancel } = answers();
    render(
      <Asking
        onConfirm={onConfirm}
        onCancel={onCancel}
        confirm="Allow"
        alternative={{ label: "Always allow", onSelect }}
      />,
    );
    expect(buttons()).toEqual(["Always allow", "Cancel", "Allow"]);
    const always = screen.getByRole("button", { name: "Always allow" });
    expect(always.dataset.variant).toBe("outline");
    await user.click(always);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("shows paragraphs and what goes under them, and lets only a long description take the focus", () => {
    const { rerender } = render(
      <Asking
        {...answers()}
        description={
          <>
            <p>First.</p>
            <p>Second.</p>
          </>
        }
      >
        <img alt="New logo" src="data:," />
      </Asking>,
    );
    const description = screen.getByText("First.").parentElement;
    expect(description?.textContent).toBe("First.Second.");
    expect(description?.hasAttribute("tabindex")).toBe(false);
    expect(screen.getByRole("img", { name: "New logo" })).toBeTruthy();
    rerender(<Asking {...answers()} description="A plan." long />);
    expect(screen.getByText("A plan.").getAttribute("tabindex")).toBe("0");
  });

  it("keeps a text's line breaks only in a long description, so a name holding one stays in line", () => {
    const { rerender } = render(
      <Asking {...answers()} description={"Remove \u201cShop\n\nTools\u201d?"} />,
    );
    expect(screen.getByText(/Remove/).className).not.toContain("whitespace-pre-line");
    rerender(<Asking {...answers()} description={"A plan.\n\nIts pages."} long />);
    expect(screen.getByText(/A plan/).className).toContain("whitespace-pre-line");
  });

  it("offers a tick that counts only when the action is chosen, unticked each time it opens (#2543)", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const dontAskAgain = { label: "Don't ask me again", onConfirmed: () => calls.push("off") };
    /** Asks, and asks again with Ask Again once answered. */
    function AskingAgain() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Ask Again
          </button>
          <ConfirmDialog
            open={open}
            title="Delete Page “About”?"
            description="6 pages of your site will change."
            confirm="Delete Page"
            cancel="Cancel"
            dontAskAgain={dontAskAgain}
            onConfirm={() => {
              calls.push("confirmed");
              setOpen(false);
            }}
            onCancel={() => {
              calls.push("cancelled");
              setOpen(false);
            }}
          />
        </>
      );
    }
    render(<AskingAgain />);
    const tick = () =>
      screen.getByRole("checkbox", { name: "Don't ask me again" }) as HTMLInputElement;

    // Ticked, then cancelled: only the cancel.
    expect(tick().checked).toBe(false);
    await user.click(tick());
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(calls).toEqual(["cancelled"]);

    // Asked again: unticked; confirmed unticked, then ticked.
    await user.click(screen.getByRole("button", { name: "Ask Again" }));
    expect(tick().checked).toBe(false);
    await user.click(screen.getByRole("button", { name: "Delete Page" }));
    await user.click(screen.getByRole("button", { name: "Ask Again" }));
    await user.click(tick());
    await user.click(screen.getByRole("button", { name: "Delete Page" }));
    expect(calls).toEqual(["cancelled", "confirmed", "off", "confirmed"]);
  });

  it("starts unticked for a question that replaces an open one (#2543)", async () => {
    const user = userEvent.setup();
    const dontAskAgain = { label: "Don't ask me again", onConfirmed: () => undefined };
    const asking = (title: string) => (
      <ConfirmDialog
        open
        title={title}
        description="6 pages of your site will change."
        confirm="Delete Page"
        cancel="Cancel"
        dontAskAgain={dontAskAgain}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    );
    const { rerender } = render(asking("Delete Page \u201cAbout\u201d?"));
    const tick = () =>
      screen.getByRole("checkbox", { name: "Don't ask me again" }) as HTMLInputElement;
    await user.click(tick());
    expect(tick().checked).toBe(true);
    rerender(asking("Delete Page \u201cTeam\u201d?"));
    expect(tick().checked).toBe(false);
  });

  it("has no tick unless asked for one", () => {
    render(<Asking {...answers()} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
