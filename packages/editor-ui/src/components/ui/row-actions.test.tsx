import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { reason } from "@webforge/i18n";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { menusFadeOut } from "../../testing.js";
import { useMenuDialog } from "../form/use-menu-dialog.js";
import { Dialog, DialogContent, DialogTitle } from "./dialog.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu.js";
import {
  menuPointOf,
  PointMenu,
  QUIET_CONTROL_CLASSES,
  RowActions,
  useRowMenus,
} from "./row-actions.js";

afterEach(cleanup);

/** A row as the panels draw one: its own button, and its actions. */
function Row({ onRename = () => {} }: { readonly onRename?: () => void }) {
  const menu = useRowMenus().of("about");
  return (
    <ul>
      <li className="group relative" onContextMenu={menu.onContextMenu}>
        <button type="button">About</button>
        <RowActions
          label="Actions for “About”"
          menu={menu}
          items={() => (
            <>
              <DropdownMenuItem onSelect={onRename}>Rename…</DropdownMenuItem>
              <DropdownMenuItem>Delete…</DropdownMenuItem>
            </>
          )}
        />
      </li>
    </ul>
  );
}

const names = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

describe("a row's actions (#1446)", () => {
  it("shows its button at rest, quietly, not hidden until the row is hovered", () => {
    render(<Row />);

    const button = screen.getByRole("button", { name: "Actions for “About”" });
    expect(button.className).not.toMatch(/opacity-0/);
    // Muted at rest, a text colour, so 4.5:1 on the panels (contrast.test.ts).
    expect(button.className).toContain("text-muted-foreground");
    expect(QUIET_CONTROL_CLASSES).toContain("group-hover:text-foreground");
  });

  it("opens the same items from its button and from a right-click on the row", async () => {
    const user = userEvent.setup();
    render(<Row />);

    await user.click(screen.getByRole("button", { name: "Actions for “About”" }));
    const fromButton = names();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.contextMenu(screen.getByRole("button", { name: "About" }), {
      button: 2,
      clientX: 40,
      clientY: 12,
    });
    expect(names()).toEqual(fromButton);
    expect(fromButton).toEqual(["Rename…", "Delete…"]);
    // Named as its button is.
    expect(screen.getByRole("menu", { name: "Actions for “About”" })).toBeTruthy();
  });

  it("opens from the keyboard's context-menu key too, and gives the focus back as it closes", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn();
    render(<Row onRename={onRename} />);
    const row = screen.getByRole("button", { name: "About" });
    row.focus();

    // Shift+F10 or the Menu key: the browser's contextmenu, with no pointer.
    fireEvent.contextMenu(row, { button: 0, clientX: 0, clientY: 0 });
    expect(names()).toEqual(["Rename…", "Delete…"]);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(row);
    expect(onRename).not.toHaveBeenCalled();
  });

  it("runs the item chosen from the right-click menu", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn();
    render(<Row onRename={onRename} />);

    fireEvent.contextMenu(screen.getByRole("button", { name: "About" }), {
      button: 2,
      clientX: 40,
      clientY: 12,
    });
    await user.click(screen.getByRole("menuitem", { name: "Rename…" }));

    expect(onRename).toHaveBeenCalledOnce();
  });
});

describe("menuPointOf", () => {
  const event = (init: { button: number; clientX: number; clientY: number }) => {
    const target = document.createElement("div");
    target.getBoundingClientRect = () => new DOMRect(100, 200, 300, 28);
    return { ...init, currentTarget: target } as unknown as Parameters<typeof menuPointOf>[0];
  };

  it("opens at the pointer for a right-click", () => {
    expect(menuPointOf(event({ button: 2, clientX: 140, clientY: 210 }))).toEqual({
      x: 140,
      y: 210,
    });
  });

  it("opens at the pointer for macOS's Ctrl+click, whose button is the left one (#1792)", () => {
    expect(menuPointOf(event({ button: 0, clientX: 140, clientY: 210 }))).toEqual({
      x: 140,
      y: 210,
    });
  });

  it("opens below the row's start from the keyboard, where there is no pointer", () => {
    // Electron's Shift+F10 and Menu key: button −1, at the mouse's last point (#1792).
    expect(menuPointOf(event({ button: -1, clientX: 140, clientY: 210 }))).toEqual({
      x: 116,
      y: 228,
    });
    expect(menuPointOf(event({ button: 0, clientX: 0, clientY: 0 }))).toEqual({ x: 116, y: 228 });
    // Some systems give the keyboard's contextmenu button 2 at (0, 0).
    expect(menuPointOf(event({ button: 2, clientX: 0, clientY: 0 }))).toEqual({ x: 116, y: 228 });
  });
});

describe("a row's button", () => {
  it("is placed on its row by itself, with nothing round it, and its menu stays closed while it's off (#2266)", async () => {
    const user = userEvent.setup();
    render(
      <div data-testid="row">
        <RowActions
          label="Actions for “About”"
          className="absolute top-0.5 right-0.5"
          unavailable={reason("shell.disabled.layoutLocked")}
          items={() => <DropdownMenuItem>Rename…</DropdownMenuItem>}
        />
      </div>,
    );
    const button = screen.getByRole("button", { name: "Actions for “About”" });
    expect(button.parentElement).toBe(screen.getByTestId("row"));
    expect(button.className).toMatch(/\babsolute top-0\.5 right-0\.5/);
    await user.click(button);
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("a row's items", () => {
  it("are worked out only while a menu is open", async () => {
    const user = userEvent.setup();
    const items = vi.fn(() => <DropdownMenuItem>Rename…</DropdownMenuItem>);
    render(<RowActions label="Actions for “About”" items={items} />);

    expect(items).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Actions for “About”" }));
    expect(items).toHaveBeenCalled();
  });
});

/** Two things with a right-click menu and no "…" button, as the Add panel's items are. */
function Items({ onFavour = () => {} }: { readonly onFavour?: (name: string) => void }) {
  const menus = useRowMenus();
  return (
    <>
      <input aria-label="Search" />
      {/* Another menu beside them, as a row's "…" is. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent aria-label="More">
          <DropdownMenuItem>Rename…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {["FAQ", "Hero"].map((name) => (
        <div key={name}>
          <button type="button" onContextMenu={menus.of(name).onContextMenu}>
            {name}
          </button>
          <PointMenu
            menu={menus.of(name)}
            label={name}
            items={() => (
              <DropdownMenuItem onSelect={() => onFavour(name)}>Add to Favourites</DropdownMenuItem>
            )}
          />
        </div>
      ))}
    </>
  );
}

describe("a right-click's menu with no button (#1975)", () => {
  it("opens at the pointer, named for what was right-clicked, and runs the item chosen", async () => {
    const user = userEvent.setup();
    const onFavour = vi.fn();
    render(<Items onFavour={onFavour} />);

    // No button of its own: only the other menu's and the two things are buttons.
    expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual([
      "More",
      "FAQ",
      "Hero",
    ]);
    fireEvent.contextMenu(screen.getByRole("button", { name: "Hero" }), {
      button: 2,
      clientX: 40,
      clientY: 12,
    });
    expect(screen.getByRole("menu", { name: "Hero" })).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: "Add to Favourites" }));

    expect(onFavour).toHaveBeenCalledExactlyOnceWith("Hero");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens one at a time, from the keyboard too, and gives the focus back as it closes", async () => {
    const user = userEvent.setup();
    render(<Items />);
    const faq = screen.getByRole("button", { name: "FAQ" });
    fireEvent.contextMenu(screen.getByRole("button", { name: "Hero" }), {
      button: 2,
      clientX: 40,
      clientY: 12,
    });
    faq.focus();

    // Shift+F10 on FAQ: its menu replaces Hero's.
    fireEvent.contextMenu(faq, { button: 0, clientX: 0, clientY: 0 });
    expect(screen.getAllByRole("menu").map((menu) => menu.getAttribute("aria-label"))).toEqual([
      "FAQ",
    ]);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(faq);
  });

  it("leaves the focus where a press outside put it, rather than taking it back (#1975)", async () => {
    const user = userEvent.setup();
    const onFavour = vi.fn();
    render(<Items onFavour={onFavour} />);
    const hero = screen.getByRole("button", { name: "Hero" });
    hero.focus();
    fireEvent.contextMenu(hero, { button: 2, clientX: 40, clientY: 12 });
    expect(screen.getByRole("menu", { name: "Hero" })).toBeTruthy();

    // A click in the search box closes the menu, and the typing goes there.
    const search = screen.getByRole("textbox", { name: "Search" });
    await user.click(search);
    await user.keyboard("faq");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(search);
    expect((search as HTMLInputElement).value).toBe("faq");
    expect(onFavour).not.toHaveBeenCalled();
  });

  it("leaves another menu opened after it open, rather than taking the focus from it (#1975)", async () => {
    const user = userEvent.setup();
    render(<Items />);
    const hero = screen.getByRole("button", { name: "Hero" });
    hero.focus();
    fireEvent.contextMenu(hero, { button: 2, clientX: 40, clientY: 12 });

    await user.click(screen.getByRole("button", { name: "More" }));
    // Past the closing menu's own focus handling, which runs as its content goes.
    await new Promise((settled) => setTimeout(settled, 50));

    expect(screen.queryByRole("menu", { name: "Hero" })).toBeNull();
    const more = screen.getByRole("menu", { name: "More" });
    expect(more.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(hero);
  });
});

describe("a row's actions that open dialogs, while a closed menu fades out (#2397, #689)", () => {
  const { fadeIn, endFade } = menusFadeOut("dropdown-menu-content");

  /** Rows whose Rename… and Delete… open dialogs, with one menu dialog, as the panels' do. */
  function DialogRows({ opened }: { readonly opened: (dialog: string) => void }) {
    const menus = useRowMenus();
    const [dialog, setDialog] = useState<string | null>(null);
    const menuDialog = useMenuDialog<string>((chosen) => {
      opened(chosen);
      setDialog(chosen);
    });
    return (
      <>
        <ul>
          {["About", "Contact"].map((name) => {
            const menu = menus.of(name);
            return (
              <li key={name} className="group relative" onContextMenu={menu.onContextMenu}>
                <button type="button">{name}</button>
                <RowActions
                  label={`Actions for “${name}”`}
                  menu={menu}
                  menuDialog={menuDialog}
                  items={() => (
                    <>
                      <DropdownMenuItem onSelect={() => menuDialog.choose(`rename ${name}`)}>
                        Rename…
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => menuDialog.choose(`delete ${name}`)}>
                        Delete…
                      </DropdownMenuItem>
                    </>
                  )}
                />
              </li>
            );
          })}
        </ul>
        <Dialog open={dialog !== null} onOpenChange={(open) => open || setDialog(null)}>
          <DialogContent>
            <DialogTitle>{dialog}</DialogTitle>
            <input aria-label="Name" />
          </DialogContent>
        </Dialog>
      </>
    );
  }

  const button = () => screen.getByRole("button", { name: "Actions for “About”" });
  const openMenu = () =>
    document.querySelector('[data-slot="dropdown-menu-content"][data-state="open"]');
  const rightClick = (name: string) =>
    fireEvent.contextMenu(screen.getByRole("button", { name }), {
      button: 2,
      clientX: 40,
      clientY: 12,
    });

  it("opens a dialog chosen at once when its menu is opened again during the fade", async () => {
    const user = userEvent.setup();
    const opened = vi.fn();
    render(<DialogRows opened={opened} />);
    await user.click(button());
    await fadeIn();
    await user.click(screen.getByRole("menuitem", { name: "Rename…" }));
    expect(opened).not.toHaveBeenCalled();

    await user.click(button());

    expect(opened.mock.calls).toEqual([["rename About"]]);
    // The menu opened again closes as the dialog takes the focus (#2397).
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(openMenu()).toBeNull();
  });

  it("opens a dialog chosen at once when another row's menu opens during the fade", async () => {
    const user = userEvent.setup();
    const opened = vi.fn();
    render(<DialogRows opened={opened} />);
    rightClick("About");
    await fadeIn();
    await user.click(screen.getByRole("menuitem", { name: "Rename…" }));
    expect(opened).not.toHaveBeenCalled();

    rightClick("Contact");
    await act(async () => undefined);

    expect(opened.mock.calls).toEqual([["rename About"]]);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(openMenu()).toBeNull();

    // A choice in the next menu still opens its dialog.
    await endFade();
    await user.keyboard("{Escape}");
    rightClick("Contact");
    await fadeIn();
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    await endFade();
    expect(opened.mock.calls).toEqual([["rename About"], ["delete Contact"]]);
  });

  it("opens a dialog once for a double-click on its item", async () => {
    const user = userEvent.setup();
    const opened = vi.fn();
    render(<DialogRows opened={opened} />);
    await user.click(button());
    await fadeIn();
    await user.dblClick(screen.getByRole("menuitem", { name: "Rename…" }));
    await endFade();

    expect(opened.mock.calls).toEqual([["rename About"]]);
  });

  it("ignores a different second choice made during the fade", async () => {
    const user = userEvent.setup();
    const opened = vi.fn();
    render(<DialogRows opened={opened} />);
    await user.click(button());
    await fadeIn();
    await user.click(screen.getByRole("menuitem", { name: "Rename…" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    await endFade();

    expect(opened.mock.calls).toEqual([["rename About"]]);
  });

  it("opens a dialog once for a double-click in the right-click menu too", async () => {
    const user = userEvent.setup();
    const opened = vi.fn();
    render(<DialogRows opened={opened} />);
    rightClick("About");
    await fadeIn();
    await user.dblClick(screen.getByRole("menuitem", { name: "Rename…" }));
    await endFade();

    expect(opened.mock.calls).toEqual([["rename About"]]);
  });
});
