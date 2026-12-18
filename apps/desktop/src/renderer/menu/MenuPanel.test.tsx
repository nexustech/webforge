// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MENU_LABEL_MAX } from "@webforge/model";
import { afterEach, describe, expect, it } from "vitest";
import { openedDialog } from "../shell/opened-dialog.test-helper.js";
import { createPanelRegistry } from "../shell/panels.js";
import { addPage, registerSitePanel, setHiddenFromNavigation } from "../site/index.js";
import { sessionWith } from "../testing/fixtures.js";
import { dragRow } from "../testing/row-drag.js";
import { sitePanelDepsForTest } from "../testing/site-fixtures.js";
import { addMenuItem } from "./menu-actions.js";

afterEach(cleanup);

function setUp() {
  const session = sessionWith();
  addPage(session, "About");
  const panels = createPanelRegistry();
  const remove = registerSitePanel(panels, session, sitePanelDepsForTest());
  const SitePanel = panels.list()[0]?.component;
  if (SitePanel === undefined) throw new Error("not registered");
  render(<SitePanel />);
  const menu = () => within(screen.getByRole("region", { name: "Menu" }));
  /** The menu's rows, by their accessible names. */
  const rows = () =>
    menu()
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? "")
      .filter((name) => !name.startsWith("Actions for") && name !== "Add to Menu");
  const labels = () => session.history.entries().map((entry) => entry.label);
  const site = () => session.history.document.getState();
  // No wait between events: the dialogs redraw on every one (see LinkField.test.tsx).
  return { session, menu, rows, labels, site, remove, user: userEvent.setup({ delay: null }) };
}

describe("MenuPanel (F-ED-17)", () => {
  it("lists the pages while the menu follows them, and adds a button with its label", async () => {
    const { menu, rows, labels, site, user, remove } = setUp();
    expect(rows()).toEqual(["My site, page", "About, page"]);
    expect(menu().getByText(/The menu lists your pages in order/)).toBeTruthy();

    await user.click(menu().getByRole("button", { name: "Add to Menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Button…" }));
    // The dialog opens once the menu has closed.
    const dialog = await openedDialog("Menu Button");
    await user.click(dialog.getByRole("textbox", { name: "Label" }));
    await user.paste("Book now");
    await user.click(dialog.getByRole("radio", { name: "Web address" }));
    await user.click(dialog.getByRole("textbox", { name: "Web address" }));
    await user.paste("book.example");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    expect(rows()).toEqual(["My site, page", "About, page", "Book now, button"]);
    expect(site().menu.items[2]).toMatchObject({
      kind: "button",
      link: { kind: "url", href: "https://book.example" },
    });
    expect(labels().at(-1)).toBe("Added menu item “Book now”");
    // Edited now: it no longer follows the pages.
    expect(menu().queryByText(/The menu lists your pages in order/)).toBeNull();
    remove();
  });

  // Apart from adding: each step redraws the panel, and together they took one test past 5 s in a
  // busy full run.
  it("follows the page order again once the menu was edited", async () => {
    const { session, menu, rows, user, remove } = setUp();
    act(() => {
      addMenuItem(session, { kind: "group", label: "More" });
    });
    expect(rows()).toEqual(["My site, page", "About, page", "More, dropdown"]);

    await user.click(menu().getByRole("button", { name: "Add to Menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Follow Page Order" }));

    expect(rows()).toEqual(["My site, page", "About, page"]);
    expect(menu().getByText(/The menu lists your pages in order/)).toBeTruthy();
    remove();
  });

  it("renames a page item by clicking it, and gives it its page's name back", async () => {
    const { menu, rows, user, remove } = setUp();

    await user.click(menu().getByRole("button", { name: "About, page" }));
    const dialog = await openedDialog("Rename Menu Item");
    // As long as a menu label may be, not the 200 characters a page title may (R10).
    expect(dialog.getByRole("textbox", { name: "Name in the menu" })).toHaveProperty(
      "maxLength",
      MENU_LABEL_MAX,
    );
    await user.clear(dialog.getByRole("textbox", { name: "Name in the menu" }));
    await user.paste("Our story");
    await user.click(dialog.getByRole("button", { name: "Rename" }));
    expect(rows()[1]).toBe("Our story, page");

    await user.click(menu().getByRole("button", { name: "Actions for “Our story”" }));
    await user.click(screen.getByRole("menuitem", { name: "Use Page Name" }));
    expect(rows()[1]).toBe("About, page");
    remove();
  });

  it("moves with Alt+arrows, hides, and removes with Delete, one step each", async () => {
    const { menu, rows, labels, user, remove } = setUp();
    const about = menu().getByRole("button", { name: "About, page" });

    about.focus();
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(rows()).toEqual(["About, page", "My site, page"]);
    // Focus stays on the moved item.
    expect(document.activeElement?.getAttribute("aria-label")).toBe("About, page");

    await user.click(menu().getByRole("button", { name: "Actions for “About”" }));
    await user.click(screen.getByRole("menuitem", { name: "Hide in Menu" }));
    expect(rows()[0]).toBe("About, page, hidden");

    menu().getByRole("button", { name: "My site, page" }).focus();
    await user.keyboard("{Delete}");
    expect(rows()).toEqual(["About, page, hidden"]);
    expect(labels().slice(-3)).toEqual([
      "Moved menu item “About”",
      "Hid menu item “About”",
      "Deleted menu item “My site”",
    ]);
    remove();
  });

  it("shows an item's actions at rest, and the same on a right-click or Shift+F10 on its row (#1446)", async () => {
    const { menu, rows, labels, user, remove } = setUp();
    const button = menu().getByRole("button", { name: "Actions for “About”" });
    // Shown quietly at rest, not hidden until the row is hovered.
    expect(button.className).not.toMatch(/opacity-0/);
    expect(button.className).toContain("text-muted-foreground");
    /** The open menu's items, in order. */
    const items = () =>
      [...screen.getByRole("menu").querySelectorAll('[role^="menuitem"]')].map(
        (item) => item.textContent,
      );
    const about = menu().getByRole("button", { name: "About, page" });

    await user.click(button);
    const fromButton = items();
    await user.keyboard("{Escape}");
    await user.pointer({ keys: "[MouseRight]", target: about });
    expect(items()).toEqual(fromButton);
    expect(fromButton).toEqual([
      "Rename…",
      "Hide in Menu",
      "Move Up",
      // Off at the end of its list, saying so (#2251).
      "Move DownAlready last.",
      "Remove from Menu",
    ]);
    // A right-click starts no drag: the item is where it was.
    expect(rows()).toEqual(["My site, page", "About, page"]);
    await user.keyboard("{Escape}");

    // From the keyboard: the browser's contextmenu, with no pointer, on the focused row.
    about.focus();
    fireEvent.contextMenu(about, { button: 0, clientX: 0, clientY: 0 });
    expect(items()).toEqual(fromButton);
    await user.click(screen.getByRole("menuitem", { name: "Hide in Menu" }));
    expect(rows()).toEqual(["My site, page", "About, page, hidden"]);
    expect(labels().at(-1)).toBe("Hid menu item “About”");
    remove();
  });

  it("shows a page hidden from navigation in its Page Settings as hidden there", () => {
    const { session, site, rows, remove } = setUp();
    const about = site().pageOrder[1];
    if (about === undefined) throw new Error("no About page");

    act(() => setHiddenFromNavigation(session, about, true));

    expect(rows()).toEqual(["My site, page", "About, page, hidden in Page Settings"]);
    remove();
  });

  it("adds a dropdown and moves items into and out of it", async () => {
    const { menu, rows, user, remove } = setUp();

    await user.click(menu().getByRole("button", { name: "Add to Menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Dropdown…" }));
    // Its field has focus, so typing goes there.
    await openedDialog("Add a Dropdown");
    await user.paste("More");
    await user.click(screen.getByRole("button", { name: "Add Dropdown" }));
    await user.click(menu().getByRole("button", { name: "Actions for “About”" }));
    await user.click(screen.getByRole("menuitem", { name: "Move into “More”" }));
    expect(rows()).toEqual(["My site, page", "More, dropdown", "About, page in “More”"]);

    await user.click(menu().getByRole("button", { name: "Actions for “About”" }));
    // A dropdown is never offered as a place for itself or other dropdowns.
    expect(screen.queryByRole("menuitem", { name: "Move into “More”" })).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "Move Out of Dropdown" }));
    expect(rows()).toEqual(["My site, page", "More, dropdown", "About, page"]);
    remove();
  });

  it("moves an item by drag, before or after another", () => {
    const { menu, rows, remove } = setUp();
    const row = (name: string) =>
      menu().getByRole("button", { name }).closest("li") as HTMLLIElement;
    // Its rows show they drag (#1744).
    expect(row("About, page").classList.contains("cursor-grab")).toBe(true);
    // happy-dom lays nothing out: a pointer below a row's top is after it.
    dragRow(row("My site, page"), row("About, page"), {}, "after");

    expect(rows()).toEqual(["About, page", "My site, page"]);
    remove();
  });
});
