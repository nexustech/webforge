import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from "./alert-dialog.js";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog.js";
import { inToasts, Toaster, toast } from "./sonner.js";

afterEach(cleanup);

/** The page's button behind the dialog: hidden from screen readers while the dialog is open. */
const outside = () => screen.getByText("Outside");

/**
 * A page with the Toaster outside a modal dialog, as the app has it (App.tsx), and a button
 * outside both: a notice with Undo shown, the focus on the dialog's Colour.
 */
async function openWithNotice(onOpenChange = vi.fn(), kind: "dialog" | "alert" = "dialog") {
  const onUndo = vi.fn();
  render(
    <>
      <button type="button">Outside</button>
      <Toaster theme="light" />
      {kind === "dialog" ? (
        <Dialog open onOpenChange={onOpenChange}>
          <DialogContent showClose={false}>
            <DialogTitle>Theme Studio</DialogTitle>
            <DialogDescription>The site's theme.</DialogDescription>
            <button type="button">Colour</button>
            <button type="button">Font</button>
          </DialogContent>
        </Dialog>
      ) : (
        <AlertDialog open onOpenChange={onOpenChange}>
          <AlertDialogContent aria-describedby={undefined}>
            <AlertDialogTitle>Delete this page?</AlertDialogTitle>
            <button type="button">Colour</button>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>,
  );
  const colour = screen.getByRole("button", { name: "Colour" });
  act(() => colour.focus());
  act(() => {
    toast("Changed Brand", {
      duration: Number.POSITIVE_INFINITY,
      action: { label: "Undo", onClick: onUndo },
    });
  });
  const undo = await screen.findByRole("button", { name: "Undo" });
  return { colour, undo, onUndo, onOpenChange };
}

// The trapped focus scope under every modal dialog, as patched (pnpm-workspace.yaml): it lets the
// focus into the toasts, without counting them inside the dialog.
describe("A notice's Undo with a modal dialog open (#1528)", () => {
  it("takes the focus, and Enter on it undoes", async () => {
    const { undo, onUndo } = await openWithNotice();
    act(() => undo.focus());
    expect(document.activeElement).toBe(undo);
    fireEvent.click(undo);
    expect(onUndo).toHaveBeenCalledOnce();
  });

  it("sends the focus that leaves the notice for elsewhere back to the dialog's control, never the notice", async () => {
    const { colour, undo } = await openWithNotice();
    act(() => undo.focus());
    // A Tab past the notice's last button, onto the page behind the dialog.
    act(() => outside().focus());
    expect(document.activeElement).toBe(colour);
  });

  it("keeps the trap for everything else outside the dialog", async () => {
    const { colour } = await openWithNotice();
    act(() => outside().focus());
    expect(document.activeElement).toBe(colour);
  });

  for (const kind of ["dialog", "alert"] as const) {
    it(`leaves Escape on the notice to the notice, never the ${kind} behind it`, async () => {
      const onOpenChange = vi.fn();
      const { undo } = await openWithNotice(onOpenChange, kind);
      act(() => undo.focus());
      fireEvent.keyDown(undo, { key: "Escape", code: "Escape" });
      expect(onOpenChange).not.toHaveBeenCalled();

      // Escape in the dialog still closes it.
      const colour = screen.getByRole("button", { name: "Colour" });
      act(() => colour.focus());
      fireEvent.keyDown(colour, { key: "Escape", code: "Escape" });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  }

  it("doesn't close the dialog for a click on the notice", async () => {
    const { undo, onOpenChange } = await openWithNotice();
    fireEvent.pointerDown(undo);
    fireEvent.click(undo);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("knows the toasts from the rest of the page", async () => {
    const { undo, colour } = await openWithNotice();
    expect(inToasts(undo)).toBe(true);
    expect(inToasts(colour)).toBe(false);
    expect(inToasts(null)).toBe(false);
  });
});
