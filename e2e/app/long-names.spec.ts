import type { Locator, Page } from "@playwright/test";
import { cutText } from "./cut-text.js";
import { editor } from "./editor.js";
import { openBothColumns, sizeWindow } from "./fits.js";
import type { WebforgeApp } from "./launch.js";
import { LONG_PAGE as PAGE, LONG_SITE as SITE } from "./long-names.js";
import { chooseFromMenu, openTitleBarMenu } from "./menus.js";
import { expect, test } from "./test.js";

// Long names in the smallest window and at 125% text (#1731, #1769; UI rules §8.4, §8.5): a site
// and a page of 60 characters can be read whole in each place that shows them. Pages and Menu wrap
// them; the command box, the breadcrumb and the page picker cut them, and show them whole in a
// tooltip, on pointing and on the keyboard's focus.

/**
 * The rounds, and whether the page picker has room for 20 characters of its title there. At 960 ×
 * 600 with both side columns open, the canvas toolbar is at its last fold, where Desktop, Tablet
 * and Mobile come first and the picker shows what it can, the rest in its tooltip (#1769).
 */
const ROUNDS = [
  { name: "960 × 600", width: 960, height: 600, zoom: 1, twentyWhole: false },
  { name: "1366 × 768 at 125%", width: 1366, height: 768, zoom: 1.25, twentyWhole: true },
] as const;

/** The fixture's window (test.ts), its app launched and closed for each test. */
let page: Page;

// Each round's app named its site and its page, as a person does: in Site Settings, and from the
// page's menu in Pages.
test.beforeEach(async ({ app, page: window }) => {
  page = window;
  // The site's name, in Site Settings.
  await chooseFromMenu(app, page, "Site", "Site Settings…");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("textbox", { name: "Site name" }).fill(SITE);
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings).toHaveCount(0);
  // The page's, from its menu in Pages, the Site tab of the right column.
  await editor(page).right.getByRole("tab", { name: "Site" }).click();
  await pages().getByRole("button", { name: "Actions for “My site”" }).click();
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  // Typed once the field has the focus: the menu takes it back as it closes.
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Page name" })).toBeFocused();
  await page.keyboard.type(PAGE);
  await page.keyboard.press("Enter");
  await expect(pages().getByRole("button", { name: new RegExp(`^${PAGE}`) })).toBeVisible();
});

const pages = () => page.getByRole("list", { name: "Pages" });

/** The breadcrumb, whose line the canvas toolbar shares: the selection changes the room on it. */
const trail = () => page.getByRole("navigation", { name: "Where the selection is" });

/**
 * Selects the page's first heading from Layers, the way each round does once its checks are past,
 * and waits for the breadcrumb to show it.
 */
async function selectHeadingInLayers(): Promise<void> {
  await (await editor(page).layersRow(/^Heading/)).click();
  await expect(trail().locator("[aria-current='location']")).toHaveText("Heading");
}

/**
 * The window as the round before `round` left it, when the rounds shared one app: at that round's
 * size with both columns open, a heading selected, and the focus off the menus. The columns keep
 * their widths as the window grows, so a round's layout depends on the one before it (#2375).
 */
async function asLeftBefore(app: WebforgeApp, round: number): Promise<void> {
  const before = ROUNDS[round - 1];
  if (before === undefined) return;
  await asLeftBefore(app, round - 1);
  await sizeWindow(app, page, before);
  await openBothColumns(page);
  await selectHeadingInLayers();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
}

/** The tooltip `target` shows on pointing at it, and then on the keyboard's focus. */
async function tooltipOf(target: Locator): Promise<{ pointing: string; focus: string }> {
  const tooltip = page.getByRole("tooltip");
  await target.hover();
  await expect(tooltip).toBeVisible();
  const pointing = (await tooltip.textContent()) ?? "";
  await page.mouse.move(0, 0);
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
  // The keyboard's focus, as Tab gives it (`:focus-visible`), straight to it.
  await target.evaluate((element) =>
    (element as HTMLElement).focus({ focusVisible: true } as FocusOptions),
  );
  await expect(target).toBeFocused();
  expect(await target.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
  await expect(tooltip).toBeVisible();
  const focus = (await tooltip.textContent()) ?? "";
  await page.keyboard.press("Escape");
  return { pointing, focus };
}

for (const [index, round] of ROUNDS.entries()) {
  test(`shows a long site's and page's names whole, at ${round.name}`, async ({ app }) => {
    await asLeftBefore(app, index);
    await sizeWindow(app, page, round);
    await openBothColumns(page);

    // Pages and Menu wrap them: no word cut, none wider than its row.
    for (const list of [pages(), page.getByRole("list", { name: "Menu items" })]) {
      const { checked, cut } = await cutText(list, "button > span:not(.sr-only)");
      expect(checked, "names measured").toBeGreaterThan(0);
      expect(cut).toEqual([]);
    }
    await expect(pages().getByText(PAGE, { exact: true })).toBeVisible();

    // The command box cuts the site's name: whole in its tooltip.
    const box = page.getByRole("banner").getByRole("button", { name: new RegExp(SITE) });
    expect(await tooltipOf(box)).toEqual({ pointing: SITE, focus: SITE });

    // The breadcrumb's page step, cut at 12 rem: whole in its tooltip.
    const step = trail().getByRole("button", { name: PAGE });
    expect(await tooltipOf(step)).toEqual({ pointing: PAGE, focus: PAGE });

    // The page picker: 20 characters whole at least, the rest in its tooltip (#1769). Its text
    // has no box of its own for `cutText`, so its inner width is measured against 20 of its
    // average characters.
    const picker = page.getByRole("combobox", { name: "Page shown" });
    const room = await picker.evaluate((select) => {
      const context = document.createElement("canvas").getContext("2d");
      if (context === null) return { inner: 0, twenty: 1 };
      context.font = getComputedStyle(select).font;
      const style = getComputedStyle(select);
      const padding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
      return { inner: select.clientWidth - padding, twenty: context.measureText("0").width * 20 };
    });
    if (round.twentyWhole) {
      expect(room.inner, "the picker's room for its title").toBeGreaterThanOrEqual(room.twenty);
    }
    expect(await tooltipOf(picker)).toEqual({ pointing: PAGE, focus: PAGE });
    // Desktop, Tablet and Mobile always stay, inside the toolbar, whatever the picker takes.
    const toolbar = editor(page).toolbar;
    const edges = await toolbar.evaluate((bar) => {
      const box = bar.getBoundingClientRect();
      return [...bar.querySelectorAll<HTMLElement>("[role='radio']")].map((radio) => {
        const { left, right } = radio.getBoundingClientRect();
        return `${radio.getAttribute("aria-label")}: ${left >= box.left - 1 && right <= box.right + 1}`;
      });
    });
    expect(edges).toEqual(["Desktop: true", "Tablet: true", "Mobile: true"]);

    // With a heading selected, its toolbar takes most of the line: the page's step gives way
    // first, and the heading's keeps at least its first letter and the ellipsis.
    await selectHeadingInLayers();
    const selected = trail().locator("[aria-current='location']");
    for (const shown of [trail().getByRole("button", { name: PAGE }), selected]) {
      expect((await shown.boundingBox())?.width ?? 0, "a step's width").toBeGreaterThanOrEqual(20);
    }

    // Edit › Undo names the rename, the page's name and all (#1739): it wraps inside the menu,
    // no word cut, the menu inside the window. macOS's menu bar lays out its own.
    if (process.platform !== "darwin") {
      await openTitleBarMenu(page, "Edit");
      const edit = page.getByRole("menu", { name: "Edit" });
      const undo = edit.getByRole("menuitem", { name: `Undo Renamed page “${PAGE}”` });
      await expect(undo).toBeVisible();
      const { checked, cut } = await cutText(edit, "[role='menuitem'] > span");
      expect(checked, "names measured").toBeGreaterThan(0);
      expect(cut).toEqual([]);
      const box = await edit.boundingBox();
      const inner = await page.evaluate(() => window.innerWidth);
      expect(box === null ? -1 : box.x + box.width, "the menu's right edge").toBeLessThanOrEqual(
        inner,
      );
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      // Escape gives the focus back to the menu's button, whose tooltip would open beside the
      // next round's: off it, and wait for the tooltip to go.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await expect(page.getByRole("tooltip")).toHaveCount(0);
    }
  });
}
