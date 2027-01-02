// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import {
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
import { DialogForTest, QuestionForTest } from "../testing/open-dialogs.test-helper.js";
import { undoReachesSite } from "./dialog-keys.js";

// What Undo and Redo reach outside a dialog's text (#3262), with the editor's real dialogs in the
// order the app opens them: the one on top decides.

afterEach(cleanup);

type Over = "another" | "question" | "menu" | "popover";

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
      <DialogForTest title="Under" open={open} editsSite={editsSite} />
      <DialogForTest title="New theme" open={over === "another"} />
      <QuestionForTest open={over === "question"} />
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

describe("a menu fading out", () => {
  menusFadeOut("dropdown-menu-content");

  it("keeps Undo while the focus is in it, as what was chosen there runs once it has gone", () => {
    const menu = (open: boolean) => (
      <DropdownMenu open={open}>
        <DropdownMenuTrigger>Edit</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Paste</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
    const { rerender } = render(menu(true));
    const item = screen.getByRole("menuitem", { name: "Paste" });
    rerender(menu(false));
    expect(item.isConnected).toBe(true);
    expect(item.closest('[data-state="closed"]')).not.toBeNull();
    act(() => item.focus());
    expect(reaches()).toBe(false);
    // Gone, with what was chosen run.
    cleanup();
    expect(reaches()).toBe(true);
  });
});
