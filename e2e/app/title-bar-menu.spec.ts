import type { Locator, Page } from "@playwright/test";
import { editor } from "./editor.js";
import { fitFaults, fitOf, sizeWindow } from "./fits.js";
import { reasonlessItems } from "./menu-reasons.js";
import { closeTitleBarMenus, openTitleBarMenu } from "./menus.js";
import { expect, test } from "./test.js";

// The editor's own menus in the title bar, on Windows and Linux; macOS uses the system's menu bar
// (LF-13), which menu-bar-keys.spec.ts covers.

test.skip(process.platform === "darwin", "The menus are in the system's menu bar on macOS");

/** The fixture's window (test.ts), its app launched and closed for each test. */
let page: Page;

test.beforeEach(async ({ app, page: window }) => {
  page = window;
  // Wide enough for the menus' titles, which fold into one Menu button below 1280 px (#1166).
  await sizeWindow(app, page, { width: 1440, height: 900 });
});

const menuBar = () => page.getByRole("menubar", { name: "App menu" });
const title = (name: string) => menuBar().getByRole("menuitem", { name, exact: true });

/** Waits until no menu is fading out: when the press used to leave its menu closed (#689). */
const closingDone = () => expect(page.locator('[role="menu"][data-state="closed"]')).toHaveCount(0);

/**
 * Where `menu`'s bottom edge is on the page, in CSS pixels. A menu that fills the room below its
 * title or item can end up to a pixel lower: its place is rounded to a whole pixel, its height
 * isn't.
 */
async function bottomOf(menu: Locator): Promise<number> {
  const box = await menu.boundingBox();
  return box === null ? Number.POSITIVE_INFINITY : box.y + box.height;
}

/**
 * "in sight" when all of `item` is in sight in `menu`, which scrolls when it doesn't fit (#1015), or
 * else where each is, top to bottom.
 */
async function sightIn(item: Locator, menu: Locator): Promise<string> {
  const [inner, outer] = await Promise.all([item.boundingBox(), menu.boundingBox()]);
  if (inner === null || outer === null) {
    return `${inner === null ? "item" : "menu"} not shown`;
  }
  const top = inner.y;
  const bottom = inner.y + inner.height;
  return top >= outer.y && bottom <= outer.y + outer.height
    ? "in sight"
    : `item ${top}–${bottom} px, menu ${outer.y}–${outer.y + outer.height} px`;
}

/** Presses End in `menu`, then waits until its last item that's on has the focus and is in sight. */
async function endReachesLastItem(menu: Locator, message?: string): Promise<void> {
  await menu.getByRole("menuitem").first().focus();
  await page.keyboard.press("End");
  const last = menu.locator('[role="menuitem"]:not([data-disabled])').last();
  await expect(last, message).toBeFocused();
  await expect.poll(() => sightIn(last, menu), message).toBe("in sight");
}

/** Opens View and chooses Show or Hide Bottom Panel, which starts View's menu fading out. */
async function chooseFromView(): Promise<void> {
  await title("View").click();
  const view = page.getByRole("menu", { name: "View" });
  await expect(view).toBeVisible();
  await view.getByRole("menuitem", { name: "Show or Hide Bottom Panel" }).click();
}

test("opens a menu clicked while it is still closing (#689), the choice made in it done at once (#2385)", async () => {
  const bottom = page.getByRole("region", { name: "Bottom panel" });
  const shownBefore = await bottom.isVisible();
  await chooseFromView();
  // Straight away, while View's menu fades out.
  await title("View").click();

  const view = page.getByRole("menu", { name: "View" });
  await expect(view).toHaveAttribute("data-state", "open");
  // And it stays open.
  await closingDone();
  await expect(view).toBeVisible();
  // The bottom panel was shown or hidden as View opened again, not once it next closes.
  await expect(bottom).toBeVisible({ visible: !shownBefore });
});

test("opens another menu clicked while the first is still closing (#689)", async () => {
  await chooseFromView();
  await title("File").click();

  const file = page.getByRole("menu", { name: "File" });
  await expect(file).toHaveAttribute("data-state", "open");
  await closingDone();
  await expect(file).toBeVisible();
});

test("gives the focus back to where it was as a dialog opened from a menu closes, folded too (#2385)", async ({
  app,
}) => {
  const preview = page.getByRole("button", { name: "Preview", exact: true }).first();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });

  await preview.focus();
  await title("Site").click();
  await page.getByRole("menuitem", { name: "Site Settings…" }).click();
  await expect(settings).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await expect(preview).toBeFocused();

  // Folded into the Menu button, in the app's smallest window.
  await sizeWindow(app, page, { width: 960, height: 600 });
  await preview.focus();
  await page.getByRole("menuitem", { name: "Menu", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "File", exact: true }).click();
  // Its name has its shortcut after it.
  await page.getByRole("menuitem", { name: /^Settings…/ }).click();
  await expect(settings).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await expect(preview).toBeFocused();
});

test("closes an open menu from its title, or a press outside it", async () => {
  const view = page.getByRole("menu", { name: "View" });
  await title("View").click();
  await expect(view).toBeVisible();
  await title("View").click();
  await expect(view).toBeHidden();

  await title("View").click();
  await expect(view).toBeVisible();
  await editor(page).left.click({ position: { x: 10, y: 200 } });
  await expect(view).toBeHidden();
});

test("groups File, Edit and View to fit a 640 px window, and opens the history panels and Site Check from the menus (#1165)", async ({
  app,
}) => {
  // A little taller than the smallest window (MIN_WINDOW_SIZE, 600 px), which View and Edit fit
  // from with 24 px rows (#1181), and wide enough for the menus' titles.
  const { height: windowHeight } = await sizeWindow(app, page, { width: 1280, height: 640 });

  for (const name of ["File", "Edit", "View"]) {
    await title(name).click();
    const menu = page.getByRole("menu", { name });
    await expect(menu).toBeVisible();
    // All of it in the window, with no scrolling, and no run of more than seven items.
    await expect.poll(() => bottomOf(menu)).toBeLessThanOrEqual(windowHeight + 1);
    const fits = await menu.evaluate((root) => root.scrollHeight <= root.clientHeight + 1);
    expect(fits, name).toBe(true);
    const runs = await menu.evaluate((root) => {
      const lengths = [0];
      for (const each of root.children) {
        if (each.getAttribute("role") === "separator") lengths.push(0);
        else lengths[lengths.length - 1] = (lengths.at(-1) ?? 0) + 1;
      }
      return lengths;
    });
    expect(runs.length, name).toBeGreaterThan(1);
    expect(Math.max(...runs), name).toBeLessThanOrEqual(7);
    // Every item that's off says why, once under its run (UR-11, UR-13, #2251).
    expect(await reasonlessItems(menu), name).toEqual([]);
    await page.keyboard.press("Escape");
    await closingDone();
  }

  // Reset Interface Zoom: left out of View at 100%, with nothing to put back ("Hide Reset at
  // 100%", product owner, #2187)…
  const view = page.getByRole("menu", { name: "View" });
  const reset = view.getByRole("menuitem", { name: /^Reset Interface Zoom/ });
  await title("View").click();
  await expect(view.getByRole("menuitem", { name: /^Zoom Out Interface/ })).toBeVisible();
  await expect(reset).toHaveCount(0);
  await page.keyboard.press("Escape");
  await closingDone();
  // …and there, on, once the zoom has changed, View still ending in the window.
  await page.keyboard.press("ControlOrMeta+Alt+Minus");
  await title("View").click();
  await expect(reset).toBeVisible();
  await expect(reset).not.toHaveAttribute("aria-disabled", "true");
  const zoomedHeight = await page.evaluate(() => window.innerHeight);
  await expect.poll(() => bottomOf(view)).toBeLessThanOrEqual(zoomedHeight + 1);
  await reset.click();
  await closingDone();
  await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(windowHeight);

  // Each from its menu: the panels were only icons in a tab strip.
  const left = editor(page).left;
  await title("Site").click();
  await page
    .getByRole("menu", { name: "Site" })
    .getByRole("menuitem", { name: /^Version History/ })
    .click();
  await expect(left.getByRole("tab", { name: "Version History" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await closingDone();
  await title("View").click();
  await page
    .getByRole("menu", { name: "View" })
    .getByRole("menuitem", { name: "Undo History" })
    .click();
  await expect(left.getByRole("tab", { name: "Undo History" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await closingDone();
  await title("Site").click();
  await page
    .getByRole("menu", { name: "Site" })
    .getByRole("menuitem", { name: /^Site Check/ })
    .click();
  await expect(
    editor(page).drawer.getByRole("tab", { name: "Site Check", selected: true }),
  ).toBeVisible();

  // And from Search Commands, by name.
  for (const name of ["Version History", "Undo History", "Site Check"]) {
    await page.getByRole("button", { name: /^Search commands/ }).click();
    const box = page.getByRole("dialog", { name: "Commands" });
    await box.getByRole("combobox").fill(name);
    await expect(box.getByRole("option", { name: new RegExp(`^${name}`) }).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(box).toBeHidden();
  }
});

test("the walk of a menu fails an item off with no reason, or its reason shown nowhere or twice (#2251)", async () => {
  // A menu built in the page, as the app's are drawn: the check, not the app, is under test.
  await page.evaluate(() => {
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Walked");
    const item = (name: string, attributes: Record<string, string>, shown?: string) => {
      const row = document.createElement("div");
      row.setAttribute("role", "menuitem");
      for (const [key, value] of Object.entries(attributes)) row.setAttribute(key, value);
      row.textContent = name;
      if (shown !== undefined) {
        const line = document.createElement("span");
        line.dataset.slot = "disabled-reason";
        line.textContent = shown;
        row.append(line);
      }
      menu.append(row);
    };
    const why = "Nothing selected: select an element first.";
    item("Open", {});
    item("Silent", { "aria-disabled": "true" });
    item("Cut", { "aria-disabled": "true", "aria-description": why });
    item("Copy", { "data-disabled": "", "aria-description": why }, why);
    item("Hidden", { "aria-disabled": "true", "aria-description": "Never shown." });
    const twice = "Nothing copied: copy a style first.";
    item("Paste Style", { "aria-disabled": "true", "aria-description": twice }, twice);
    item("Paste Look", { "aria-disabled": "true", "aria-description": twice }, twice);
    /** What an item's `aria-describedby` names: a tooltip, open or its hidden copy (UR-15). */
    const described = (id: string, text: string, { open = false, why = false }) => {
      const tip = document.createElement("span");
      tip.id = id;
      if (open) tip.setAttribute("role", "tooltip");
      tip.hidden = !open;
      const words = document.createElement("span");
      if (why) words.dataset.slot = "disabled-reason";
      words.textContent = text;
      tip.append(words);
      document.body.append(tip);
    };
    described("walked-tip", "Already the default.", { why: true });
    item("Reset to Default", { "aria-disabled": "true", "aria-describedby": "walked-tip" });
    // Walked while its tooltip is open: the tooltip says why, or, an ordinary one, doesn't.
    described("walked-open", "Already the default.", { open: true, why: true });
    item("Reset to Theme's Look", { "aria-disabled": "true", "aria-describedby": "walked-open" });
    described("walked-name", "Reset Every Option", { open: true });
    item("Reset All", { "aria-disabled": "true", "aria-describedby": "walked-name" });
    described("walked-plain", "Resets every option in this group.", {});
    item("Reset Group", { "aria-disabled": "true", "aria-describedby": "walked-plain nowhere" });
    document.body.append(menu);
  });
  expect(await reasonlessItems(page.getByRole("menu", { name: "Walked" }))).toEqual([
    `"Silent" is off and doesn't say why`,
    `"Reset All" is off and doesn't say why`,
    // What it's described by is no reason, and its tooltip names nothing in the page.
    `"Reset Group" is off and doesn't say why`,
    `"Hidden": off, the reason shown under none of them: Never shown.`,
    `"Paste Style", "Paste Look": off, the reason shown under "Paste Style", "Paste Look", not once under the last: Nothing copied: copy a style first.`,
  ]);
});

test("shows View as the zoom fits.ts sets draws it: Reset Interface Zoom at 125%, none at 100% (#2256)", async ({
  app,
}) => {
  // fits.ts zooms through the editor's own preferences, as the keys do, so the editor draws that
  // zoom: dialog-fit's zoomed rounds see the View people see there.
  const view = page.getByRole("menu", { name: "View" });
  const reset = view.getByRole("menuitem", { name: /^Reset Interface Zoom/ });
  // 768 CSS px wide, within a pixel, as sizeWindow waits for.
  await sizeWindow(app, page, { width: 960, height: 600, zoom: 1.25 });
  await openTitleBarMenu(page, "View");
  await expect(reset).toBeVisible();
  await expect(reset).not.toHaveAttribute("aria-disabled", "true");
  await closeTitleBarMenus(page);
  await sizeWindow(app, page, { width: 960, height: 600 });
  await openTitleBarMenu(page, "View");
  await expect(view.getByRole("menuitem", { name: /^Zoom Out Interface/ })).toBeVisible();
  await expect(reset).toHaveCount(0);
  await closeTitleBarMenus(page);
});

// Quarantined (#3011): the Menu button's menu can stay open as the bar unfolds, so two Views show.
test.fixme("is opened by the tests' helper while the window's resize folds or unfolds its titles (#3005)", async ({
  app,
}) => {
  for (const [from, to] of [
    [960, 1440],
    [1440, 960],
  ] as const) {
    // At several moments: before the helper looks, and between its look and its click.
    for (const after of [0, 5, 10, 20, 40]) {
      await sizeWindow(app, page, { width: from, height: 600 });
      await app.evaluate(
        ({ BrowserWindow }, [width, ms]) => {
          setTimeout(() => BrowserWindow.getAllWindows()[0]?.setContentSize(width, 600), ms);
        },
        [to, after] as const,
      );
      await openTitleBarMenu(page, "View");
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(to);
      await closeTitleBarMenus(page);
    }
  }
});

test("is opened by the tests' helper from its title while the folded Menu's own View shows too (#3011)", async ({
  app,
}) => {
  await sizeWindow(app, page, { width: 1440, height: 600 });
  // As the bar unfolds, for as long as the Menu button's menu takes to close: built in the page, so
  // it's there for sure.
  await page.evaluate(() => {
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Menu");
    menu.innerHTML = '<div role="menuitem">View</div>';
    document.body.append(menu);
  });
  await openTitleBarMenu(page, "View");
  await page.evaluate(() => document.querySelector('[role="menu"][aria-label="Menu"]')?.remove());
  await closeTitleBarMenus(page);
});

test("closes an open menu as the window's resize folds or unfolds its title (#3011)", async ({
  app,
}) => {
  const bar = page.getByRole("menubar", { name: "App menu" });
  // Its Menu button goes as the bar unfolds, and View's title as it folds.
  for (const [from, to, title] of [
    [960, 1440, "Menu"],
    [1440, 960, "View"],
  ] as const) {
    await sizeWindow(app, page, { width: from, height: 600 });
    await bar.getByRole("menuitem", { name: title, exact: true }).click();
    await expect(page.getByRole("menu", { name: title, exact: true })).toBeVisible();
    await sizeWindow(app, page, { width: to, height: 600 });
    await expect(page.getByRole("menu"), title).toHaveCount(0);
  }
});

test("keeps Edit, with nothing selected, inside the smallest window at 125% and 150% text, scrolling to its last item (#2552)", async ({
  app,
}) => {
  // The issue's acceptance at these sizes: Edit, folded into the Menu button, sits inside the window
  // and below the title bar, and its last item can be reached (#2552). Here it's capped at the title
  // bar's edge, a whole device pixel, so the rounding never shows: the check that fails without the
  // 1 px of room is dialog-fit's round at 1366 × 768 and 125%.
  const edit = page.getByRole("menu", { name: "Edit" });
  for (const zoom of [1.25, 1.5]) {
    await sizeWindow(app, page, { width: 960, height: 600, zoom });
    await openTitleBarMenu(page, "Edit");
    // Nothing selected: the element's items are off, each saying why, so the menu is at its tallest.
    await expect(edit.getByRole("menuitem", { name: /^Copy/ })).toHaveAttribute(
      "aria-description",
      "Nothing selected: select an element first.",
    );
    const at = `at ${zoom * 100}%`;
    expect(fitFaults(await fitOf(edit), [2]), at).toEqual([]);
    await endReachesLastItem(edit, at);
    await closeTitleBarMenus(page);
  }
});

test("lists Edit in its groups, and the site's settings, theme and stylesheet under Site (#1016)", async ({
  app,
}) => {
  // As short as the smallest window (MIN_WINDOW_SIZE), where Edit, as View, is taller than the room
  // below it by a row or two (#1181), and wide enough for the menus' titles.
  const { height: windowHeight } = await sizeWindow(app, page, { width: 1280, height: 600 });

  await title("Edit").click();
  const edit = page.getByRole("menu", { name: "Edit" });
  await expect(edit).toBeVisible();
  // Undo; clipboard; arranging; the Style, Select and Shared Section submenus; notes; find.
  await expect(edit.getByRole("separator")).toHaveCount(5);
  // It ends inside the window and scrolls instead (#1015)…
  await expect.poll(() => bottomOf(edit)).toBeLessThanOrEqual(windowHeight + 1);
  // …so its last item can still be reached, and is shown in it.
  await endReachesLastItem(edit);

  // → opens a submenu, ← closes it; a disabled item there still says why.
  const styleItem = edit.getByRole("menuitem", { name: "Style", exact: true });
  await styleItem.focus();
  await page.keyboard.press("ArrowRight");
  const style = page.getByRole("menu", { name: "Style" });
  await expect(style.getByRole("menuitem")).toHaveText([
    /^Style This…/,
    /^Copy Style/,
    /^Paste Style/,
    /^Apply Look/,
    /^Apply Look/,
  ]);
  await expect(style.getByRole("menuitem", { name: /^Paste Style/ })).toHaveAttribute(
    "aria-description",
    /.+/,
  );
  // Every item off in it says why, once under its run, as in the menus above (#2251).
  expect(await reasonlessItems(style)).toEqual([]);
  await page.keyboard.press("ArrowLeft");
  await expect(style).toBeHidden();
  await expect(styleItem).toBeFocused();

  // Shared Section's items are named without its word; the command box keeps the full names.
  await edit.getByRole("menuitem", { name: "Shared Section", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  const shared = page.getByRole("menu", { name: "Shared Section" });
  // Opened near the bottom, it stays inside the window too.
  await expect(shared).toBeVisible();
  await expect.poll(() => bottomOf(shared)).toBeLessThanOrEqual(windowHeight + 1);
  await expect(shared.getByRole("menuitem")).toHaveText([
    /^Save as Shared Section…/,
    /^Rename…/,
    /^Delete(?!…)/,
    /^Detach/,
    /^Paste as Linked Copy/,
  ]);
  expect(await reasonlessItems(shared)).toEqual([]);
  await page.keyboard.press("Escape");
  await closingDone();

  // The menus' order: File, Edit, View, Site, Help.
  await expect(menuBar().getByRole("menuitem")).toHaveText([
    "File",
    "Edit",
    "View",
    "Site",
    "Help",
  ]);
  await title("Site").click();
  const site = page.getByRole("menu", { name: "Site" });
  await expect(site.getByRole("menuitem")).toHaveText([
    "Site Settings…",
    "Show Theme Tab",
    "Theme Studio…",
    /^Site Check/,
    /^Version History/,
  ]);
  await page.keyboard.press("Escape");
  await closingDone();

  // Stylesheet joins them in Advanced mode only, and View lists no theme.
  await title("View").click();
  const view = page.getByRole("menu", { name: "View" });
  await expect(view.getByRole("menuitem", { name: /^Theme/ })).toHaveCount(0);
  // View too is a row or two taller than the room here: it scrolls to its last item (#1181).
  await expect.poll(() => bottomOf(view)).toBeLessThanOrEqual(windowHeight + 1);
  await endReachesLastItem(view);
  await view.getByRole("menuitem", { name: "Use Advanced Mode" }).click();
  await closingDone();
  await title("Site").click();
  await expect(site.getByRole("menuitem", { name: "Stylesheet", exact: true })).toBeVisible();
});
