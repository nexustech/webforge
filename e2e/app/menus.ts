import { type ElectronApplication, expect, type Page } from "@playwright/test";
import { APP_START_TIMEOUT_MS } from "./launch.js";

// The editor's menus (File, Edit, View, Site, Help): in the title bar on Windows and Linux, in the
// system's menu bar on macOS (LF-13), where a test chooses an item through Electron's own menu.

/** Whether macOS's menu bar holds the menus. */
const nativeMenus = process.platform === "darwin";

/** An item's label: its start, or a pattern it matches (`/^Delete(?! shared)/`). */
type ItemName = string | RegExp;

/**
 * `item` as the one pattern both menu bars match it by (#1016 review): a string is the start of the
 * label, case and all, in the title bar's menus as in macOS's, so a spec can't pass on one alone.
 */
const patternOf = (item: ItemName): RegExp =>
  typeof item === "string" ? new RegExp(`^${item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) : item;

/** What {@link inMenuBar} and {@link findMenuItem} give when they find the item. */
const FOUND = "found";

/**
 * In the menu bar's menu `menu`, the item named `item`: clicked, or looked for. {@link FOUND} once
 * it's there and on, or else what the menu holds.
 */
function inMenuBar(
  app: ElectronApplication,
  menu: string,
  item: ItemName,
  click: boolean,
): Promise<string> {
  // A pattern crosses into the main process as its source and flags.
  const { source, flags } = patternOf(item);
  return app.evaluate(
    ({ Menu }, [menuLabel, itemSource, itemFlags, clickIt, found]) => {
      const pattern = new RegExp(itemSource, itemFlags);
      const top = Menu.getApplicationMenu()?.items.find((each) => each.label === menuLabel);
      const items = top?.submenu?.items ?? [];
      const named = items.find((each) => pattern.test(each.label));
      if (named === undefined) {
        const labels = items.map((each) => each.label).filter((label) => label !== "");
        return top === undefined
          ? `no menu ${menuLabel}`
          : `no ${pattern} in ${menuLabel}: ${labels.join(", ")}`;
      }
      if (!named.enabled) return `${named.label} is off`;
      if (clickIt) named.click();
      return found;
    },
    [menu, source, flags, click, FOUND] as const,
  );
}

/** How long one try of {@link openTitleBarMenu} waits for each thing it looks for. */
const TRY_MS = 2_000;

/**
 * Opens the editor's menu `menu` ("File"…) in the title bar: from its title, or, while the title
 * bar is too narrow for the titles (#1166), from the Menu button they fold into. The bar can fold or
 * unfold between a look and a click, as the window is being resized (#3005), so each try looks
 * again at which of the two shows, until the menu is open; one that an earlier try opened stays as
 * it is. A title and the Menu button's item of the same name are each looked for in their own place,
 * as both show while the Menu button's menu closes (#3011). It may take as long as the app may to
 * start, since it can be a test's first wait after a launch, before either is drawn (#2060).
 */
export async function openTitleBarMenu(page: Page, menu: string): Promise<void> {
  // The wide and the folded menu bar share the name; only one shows at a time.
  const bar = page.getByRole("menubar", { name: "App menu" });
  const folded = bar.getByRole("menuitem", { name: "Menu", exact: true });
  const title = bar.getByRole("menuitem", { name: menu, exact: true });
  const inFolded = page
    .getByRole("menu", { name: "Menu", exact: true })
    .getByRole("menuitem", { name: menu, exact: true });
  const opened = page
    .locator('[role="menu"][data-state="open"]')
    .and(page.getByRole("menu", { name: menu, exact: true }));
  await expect(async () => {
    if (await opened.isVisible()) return;
    if (await title.isVisible()) {
      await title.click({ timeout: TRY_MS });
    } else {
      if (!(await inFolded.isVisible())) await folded.click({ timeout: TRY_MS });
      await inFolded.click({ timeout: TRY_MS });
    }
    await expect(opened).toBeVisible({ timeout: TRY_MS });
  }).toPass({ timeout: APP_START_TIMEOUT_MS });
}

/** Closes the title bar's menus, the Menu button's included, once they've faded out. */
export async function closeTitleBarMenus(page: Page): Promise<void> {
  const open = page.locator('[role="menu"][data-state="open"]');
  await page.keyboard.press("Escape");
  if ((await open.count()) > 0) await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** Chooses `item` (the start of its label, or a pattern) in the editor's menu `menu` ("File"…). */ export async function chooseFromMenu(
  app: ElectronApplication,
  page: Page,
  menu: string,
  item: ItemName,
): Promise<void> {
  if (nativeMenus) {
    // The renderer sends its menus once its commands are registered.
    await expect.poll(() => inMenuBar(app, menu, item, true)).toBe(FOUND);
    return;
  }
  await openTitleBarMenu(page, menu);
  await page.getByRole("menuitem", { name: patternOf(item) }).click();
}

/**
 * "found" when the editor's menu `menu` lists an item whose label starts with `item`, or matches
 * it, or else what the menu lists.
 */
export async function findMenuItem(
  app: ElectronApplication,
  page: Page,
  menu: string,
  item: ItemName,
): Promise<string> {
  if (nativeMenus) return inMenuBar(app, menu, item, false);
  await openTitleBarMenu(page, menu);
  const pattern = patternOf(item);
  const found = (await page.getByRole("menuitem", { name: pattern }).count()) > 0;
  const listed = found
    ? []
    : await page.getByRole("menu", { name: menu }).getByRole("menuitem").allInnerTexts();
  await closeTitleBarMenus(page);
  return found ? FOUND : `no ${pattern} in ${menu}: ${listed.join(", ")}`;
}

/** Whether the editor's menu `menu` lists an item whose label starts with `item`, or matches it. */
export async function hasMenuItem(
  app: ElectronApplication,
  page: Page,
  menu: string,
  item: ItemName,
): Promise<boolean> {
  return (await findMenuItem(app, page, menu, item)) === FOUND;
}

/** An item of a submenu: its label, whether it can be chosen, and the reason it shows if not. */
interface SubmenuItem {
  readonly label: string;
  readonly enabled: boolean;
  readonly reason?: string;
}

/** In the menu bar's menu `menu`, the items of the submenu `submenu` opens, separators left out. */
function submenuInMenuBar(
  app: ElectronApplication,
  menu: string,
  submenu: string,
): Promise<SubmenuItem[]> {
  return app.evaluate(
    ({ Menu }, [menuLabel, submenuLabel]) => {
      const top = Menu.getApplicationMenu()?.items.find((each) => each.label === menuLabel);
      const opener = top?.submenu?.items.find((each) => each.label === submenuLabel);
      return (opener?.submenu?.items ?? [])
        .filter((each) => each.type !== "separator")
        .map((each) => ({
          label: each.label,
          enabled: each.enabled,
          ...(each.sublabel ? { reason: each.sublabel } : {}),
        }));
    },
    [menu, submenu] as const,
  );
}

/**
 * The items of the submenu `submenu` in the editor's menu `menu` (File › Open Recent, 3.18): their
 * labels, whether each can be chosen, and the reason shown under one that can't (#2187).
 */
export async function submenuItems(
  app: ElectronApplication,
  page: Page,
  menu: string,
  submenu: string,
): Promise<SubmenuItem[]> {
  if (nativeMenus) return submenuInMenuBar(app, menu, submenu);
  await openTitleBarMenu(page, menu);
  await page.getByRole("menuitem", { name: submenu, exact: true }).click();
  const items = page.getByRole("menu", { name: submenu }).getByRole("menuitem");
  await expect(items.first()).toBeVisible();
  const found = await items.evaluateAll((elements) =>
    elements.map((element) => {
      // The reason line is hidden from the row's name, which it describes instead.
      const reason = element.querySelector("[data-slot='disabled-reason']")?.textContent ?? "";
      const label = (element.textContent ?? "").replace(reason, "");
      return {
        label,
        enabled: element.getAttribute("aria-disabled") !== "true",
        ...(reason === "" ? {} : { reason }),
      };
    }),
  );
  await closeTitleBarMenus(page);
  return found;
}

/**
 * Chooses `item` (the start of its label, or a pattern) in the submenu `submenu` of the editor's
 * menu `menu`: File › Open Recent (3.18), Edit › Style (#1016).
 */
export async function chooseFromSubmenu(
  app: ElectronApplication,
  page: Page,
  menu: string,
  submenu: string,
  item: ItemName,
): Promise<void> {
  if (nativeMenus) {
    const { source, flags } = patternOf(item);
    // The renderer sends its menus once its commands are registered.
    await expect
      .poll(() =>
        app.evaluate(
          ({ Menu }, [menuLabel, submenuLabel, itemSource, itemFlags]) => {
            const named = (label: string) => new RegExp(itemSource, itemFlags).test(label);
            const top = Menu.getApplicationMenu()?.items.find((each) => each.label === menuLabel);
            const opener = top?.submenu?.items.find((each) => each.label === submenuLabel);
            const found = opener?.submenu?.items.find((each) => named(each.label));
            if (found === undefined || !found.enabled) return false;
            found.click();
            return true;
          },
          [menu, submenu, source, flags] as const,
        ),
      )
      .toBe(true);
    return;
  }
  await openTitleBarMenu(page, menu);
  await page.getByRole("menuitem", { name: submenu, exact: true }).click();
  await page
    .getByRole("menu", { name: submenu })
    .getByRole("menuitem", { name: patternOf(item) })
    .click();
}
