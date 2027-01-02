// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  PointPopover,
} from "@webforge/editor-ui";
import { menusFadeOut } from "@webforge/editor-ui/testing";
import { afterEach, describe, expect, it } from "vitest";
import { undoReachesSite } from "./dialog-keys.js";

// What Undo and Redo reach outside a dialog's text (#3262), with the editor's real dialogs in the
// order the app opens them: the one on top decides.

afterEach(cleanup);

type Over = "another" | "question" | "menu" | "popover";

/** A dialog's content with its title, Theme Studio's if it edits the site. */
function Content({ name, editsSite = false }: { name: string; editsSite?: boolean }) {
  return (
    <DialogContent editsSite={editsSite}>
      <DialogTitle>{name}</DialogTitle>
      <DialogDescription>{name}</DialogDescription>
    </DialogContent>
  );
}

/** A dialog, and what's open over it. */
function Stack({
  editsSite = false,
  open = true,
  over,
}: {
  editsSite?: boolean;
  open?: boolean;
  over?: Over;
}) {
  return (
    <>
      <Dialog open={open}>
        <Content name="Under" editsSite={editsSite} />
      </Dialog>
      <Dialog open={over === "another"}>
        <Content name="New theme" />
      </Dialog>
      <AlertDialog open={over === "question"}>
        <AlertDialogContent>
          <AlertDialogTitle>Switch?</AlertDialogTitle>
          <AlertDialogDescription>Every page.</AlertDialogDescription>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>
      <DropdownMenu open={over === "menu"}>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuSub open>
            <DropdownMenuSubTrigger>Style</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>Copy</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      <PointPopover
        at={{ x: 1, y: 1 }}
        open={over === "popover"}
        onOpenChange={() => undefined}
        label="Colour"
      >
        <button type="button">Done</button>
      </PointPopover>
    </>
  );
}
const reaches = () => undoReachesSite(document);

describe("undoReachesSite (#3262)", () => {
  it("is the site's with nothing open, and with a popover alone", () => {
    const { rerender } = render(<Stack open={false} />);
    expect(reaches()).toBe(true);
    rerender(<Stack open={false} over="popover" />);
    expect(screen.queryByRole("dialog", { name: "Colour" })).not.toBeNull();
    expect(reaches()).toBe(true);
  });

  it("is nothing's behind a dialog, unless it says it edits the site", () => {
    const { rerender } = render(<Stack />);
    expect(reaches()).toBe(false);
    rerender(<Stack over="popover" />);
    expect(reaches()).toBe(false);
    rerender(<Stack editsSite />);
    expect(reaches()).toBe(true);
    rerender(<Stack editsSite over="popover" />);
    expect(reaches()).toBe(true);
  });

  it.each(["another", "question", "menu"] as const)(
    "is nothing's with %s over a dialog that edits the site, which decides again once it closes",
    (over) => {
      const { rerender } = render(<Stack editsSite />);
      rerender(<Stack editsSite over={over} />);
      expect(reaches()).toBe(false);
      rerender(<Stack editsSite />);
      expect(reaches()).toBe(true);
    },
  );
});

describe("a dialog fading out", () => {
  menusFadeOut("dialog-content");

  it("decides nothing: what's under it does", () => {
    const { rerender } = render(<Stack editsSite over="another" />);
    expect(reaches()).toBe(false);
    rerender(<Stack editsSite />);
    expect(screen.queryByText("New theme", { selector: "h2" })).not.toBeNull();
    expect(reaches()).toBe(true);
  });

  it("leaves Undo to the site at once as Settings closes", () => {
    const { rerender } = render(<Stack />);
    rerender(<Stack open={false} />);
    expect(screen.queryByText("Under", { selector: "h2" })).not.toBeNull();
    expect(reaches()).toBe(true);
  });
});
