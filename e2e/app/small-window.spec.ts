import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { titleBarFaults, titleBarLayout } from "./fits.js";
import { removeWhenFree, waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { saveStatus } from "./save-status.js";
import { stubFileDialogs } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// The smallest window there is, 960 × 600 (#1166): a site opened there for the first time shows
// its page at a size to read, with the left column as its strip, and a side column opened there
// folds the other instead of squeezing the page. A window made that small with both columns open
// folds the left, and opens it again once wide (#1742).

/** The test's window: the fixture's (test.ts), or the relaunched app's after a restart. */
let page: Page;
/** The app's user data, kept across a restart, in a folder of the test's own. */
let userData: string;
/** The site the test makes, in the test's folder (test.ts). */
let sitePath: string;

/**
 * The fixture (test.ts), each test's app launched without a site, on the start screen, its user
 * data in a folder of its own, which `savedColumns` reads: removed after the app has closed.
 */
const test = fixture.extend({
  launch: async ({ launch }, use) => {
    const dir = mkdtempSync(join(tmpdir(), "webforge-small-"));
    userData = join(dir, "user-data");
    try {
      await use({ ...launch, site: false, userDataDir: userData });
    } finally {
      void removeWhenFree(dir);
    }
  },
});

test.beforeEach(async ({ app, page: start, folder }) => {
  page = start;
  sitePath = join(folder, "Bakery.wforge");
  // The start screen first, made small, so the site opens at that size: its first layout.
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600),
  );
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(960);
  await stubFileDialogs(app, sitePath);
  await page
    .getByRole("button", { name: "Choose a Template Yourself…", exact: true })
    .first()
    .click();
  const newSite = page.getByRole("dialog", { name: "New Site" });
  await newSite.getByRole("textbox", { name: "Site name" }).fill("Bakery");
  await newSite.getByRole("button", { name: "Create" }).click();
  await waitForCanvas(page);
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(960);
});

/** The side columns' layout as saved, in percentages of the window's width; none yet, undefined. */
function savedColumns(): Record<string, number> | undefined {
  const file = join(userData, "preferences.json");
  try {
    const preferences = existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as {
          panelLayout?: Record<string, Record<string, number>>;
        })
      : {};
    return preferences.panelLayout?.["shell.columns"];
  } catch {
    // Read while it's written.
    return undefined;
  }
}

/** Whether macOS's menu bar holds the menus, so the title bar has none (LF-13). */
const nativeMenus = process.platform === "darwin";

const toolbar = () => page.getByRole("toolbar", { name: "Canvas" });

/** The canvas's zoom, as its Zoom box says it: "Fit (62%)" → 62. */
async function zoomPercent(): Promise<number> {
  const shown = await toolbar()
    .getByRole("combobox", { name: "Zoom" })
    .locator("option:checked")
    .textContent();
  const match = /(\d+)%/.exec(shown ?? "");
  return match === null ? 0 : Number(match[1]);
}

test("opens a site at a size to read, the left column a strip, Publish and Site Check named (#1166)", async () => {
  await expect(leftPanels()).toBeHidden();
  // 58% at 960 × 600: the frame is 590 px against Desktop's 1024 px minimum (PH2-18). Reaching 60%
  // would narrow the Edit panel below #1007's width or take the canvas's padding (#1166's acceptance).
  await expect.poll(zoomPercent).toBeGreaterThanOrEqual(58);

  // Their words, not only coloured icons: Publish, and what Site Check found.
  const banner = page.getByRole("banner");
  const publish = banner.getByRole("button", { name: "Publish" });
  await expect(publish).toHaveText("Publish");
  await expect(banner.getByRole("button", { name: /^Site Check: / })).toHaveText(
    /\d+ to fix|tips?|No problems/,
  );
  // A narrow title bar: the menus' titles folded into one Menu button, which opens them. macOS has
  // its menus in the system's menu bar, none in the title bar (LF-13).
  if (!nativeMenus) {
    await expect(banner.getByRole("menuitem", { name: "File", exact: true })).toBeHidden();
    await banner.getByRole("menuitem", { name: "Menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "File", exact: true }).click();
    await expect(page.getByRole("menu", { name: "File" })).toBeVisible();
    await page.keyboard.press("Escape");
    if ((await page.locator('[role="menu"][data-state="open"]').count()) > 0) {
      await page.keyboard.press("Escape");
    }
    await expect(page.getByRole("menu")).toHaveCount(0);
  }

  // The search box at its least, 140 px, the site's name in it whole.
  const search = banner.getByRole("button", { name: /^Search commands/ });
  expect((await search.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(139);
  expect(
    await search
      .getByText("Bakery", { exact: true })
      .evaluate((name) => name.scrollWidth <= name.clientWidth),
  ).toBe(true);

  // With each count Site Check can show there at its widest, all of it in sight, with room to
  // spare.
  for (const count of ["99 to fix", "99 tips", "No problems"]) {
    await expectTitleBarFits(count, 960);
  }
});

test("shows the menus' titles again in a wide window, all of it fitting (#1166)", async ({
  app,
}) => {
  await sizeWindow(app, 1280, 900, 1280);
  if (!nativeMenus) {
    const menuBar = page.getByRole("banner").getByRole("menubar", { name: "App menu" });
    await expect(menuBar.getByRole("menuitem")).toHaveText([
      "File",
      "Edit",
      "View",
      "Site",
      "Help",
    ]);
  }
  // The narrowest with them, Site Check's whole count at its widest beside them: nothing over
  // anything else or cut off, though with nothing to spare on Linux, whose type is wider (30 px on
  // Windows, 0 on Linux).
  await expectTitleBarFits("99 to fix · 99 tips", 1280, 0);
});

/**
 * Text size `zoom` in the smallest window a screen `screen` px wide allows (#1195): the window's
 * least grows with the text size, to 960 px times it, but no wider than the screen. A smaller
 * screen is stood in for by lowering the window's least, as only the window's width matters here.
 */
async function atTextSize(app: ElectronApplication, zoom: number, screen: number): Promise<number> {
  await page.evaluate(
    (interfaceZoom) =>
      (
        window as unknown as { webforge: { prefs: { set(change: unknown): Promise<unknown> } } }
      ).webforge.prefs.set({ interfaceZoom }),
    zoom,
  );
  const width = Math.min(Math.round(960 * zoom), screen);
  // The page's own width at that zoom, in CSS px: once the window is that wide, not before. A
  // window coming from a wider one is already at least as wide before it shrinks, and the app sets
  // the window's least as the text size changes, maybe after this lowered it (#1293): so it's set
  // again until the window is that wide.
  const css = Math.floor(width / zoom);
  await sizeWindow(app, width, 700, css);
  return css;
}

/**
 * Sizes `app`'s window's content to `width` × `height` until its page is `css` CSS px wide, within
 * a pixel (#1293): a resize can be undone by the app's own least for the text size, set as that
 * changes, or not have landed yet, so it's set again until it holds.
 */
async function sizeWindow(
  app: ElectronApplication,
  width: number,
  height: number,
  css: number,
): Promise<void> {
  await expect(async () => {
    await app.evaluate(
      ({ BrowserWindow }, size) => {
        const main = BrowserWindow.getAllWindows()[0];
        main?.setMinimumSize(600, 400);
        main?.setContentSize(size.width, size.height);
      },
      { width, height },
    );
    const inner = await page.evaluate(() => window.innerWidth);
    expect(Math.abs(inner - css)).toBeLessThanOrEqual(1);
  }).toPass();
}

for (const [zoom, screen] of [
  [1.1, 1280],
  [1.25, 1280],
  [1.5, 1280],
  [1.25, 1024],
] as const) {
  test(`fits the title bar at ${Math.round(zoom * 100)}% text size on a ${screen} px screen (#1195)`, async ({
    app,
  }) => {
    const css = await atTextSize(app, zoom, screen);
    const banner = page.getByRole("banner");
    for (const count of ["99 to fix", "99 tips", "No problems"]) {
      await expectTitleBarFits(count, css);
    }
    // Their words still: Design | Content, Site Check's count and Publish.
    await expect(banner.getByRole("radio", { name: "Design" })).toHaveText("Design");
    await expect(banner.getByRole("button", { name: "Publish" })).toHaveText("Publish");
  });
}

/** The title bar's width from which its phone preview cue shows its words and Stop (#1438). */
const PHONE_CUE_WORDS = 1440;

// The window's least is 960 px times the text size (#1195): at 125%, 1200 px, or a 1024 px
// screen's width, the smallest the title bar is drawn at.
for (const [width, height, zoom] of [
  [960, 600, 1],
  [1366, 768, 1],
  [1200, 750, 1.25],
  [1366, 768, 1.25],
  [1024, 700, 1.25],
] as const) {
  test(`fits the title bar with the phone preview and Advanced mode on, ${width} × ${height} at ${zoom * 100}% text (#1438, #1749)`, async ({
    app,
  }) => {
    if (zoom !== 1) {
      await page.evaluate(
        (interfaceZoom) =>
          (
            window as unknown as {
              webforge: { prefs: { set(change: unknown): Promise<unknown> } };
            }
          ).webforge.prefs.set({ interfaceZoom }),
        zoom,
      );
    }
    const css = Math.floor(width / zoom);
    await sizeWindow(app, width, height, css);

    // On, its dialog closed: the cue stays in the title bar.
    await chooseFromMenu(app, page, "File", "Preview on Phone…");
    const dialog = page.getByRole("dialog", { name: "Preview on your phone" });
    await expect(dialog.getByRole("img", { name: "QR code of the preview's address" })).toBeVisible(
      { timeout: 15_000 },
    );
    // Its close button: Escape would first close the tooltip of Help, which has the focus.
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(dialog).toHaveCount(0);

    const banner = page.getByRole("banner");
    // Advanced mode's mark beside Design | Content, at every width (UR-9).
    await chooseFromMenu(app, page, "View", "Use Advanced Mode");
    await expect(banner.getByRole("button", { name: "Advanced", exact: true })).toBeVisible();
    const words = banner.getByRole("button", { name: "Stop Phone Preview" });
    const icon = banner.getByRole("button", { name: "Phone preview on" });
    if (css >= PHONE_CUE_WORDS) {
      await expect(words).toBeVisible();
      await expect(icon).toBeHidden();
    } else {
      await expect(icon).toBeVisible();
      await expect(words).toBeHidden();
    }
    for (const count of ["99 to fix", "99 tips", "No problems"]) {
      // The narrowest, with Site Check's widest short count beside the cue: nothing over anything
      // else or cut off, though with less than the usual room to spare (1.6 px on Windows).
      await expectTitleBarFits(count, css, css === 960 && count === "No problems" ? 0 : 4);
    }
    await expect(banner.getByRole("button", { name: "Publish" })).toHaveText("Publish");

    // The icon opens the dialog for the preview as it is, with Stop, which stops it.
    if (css < PHONE_CUE_WORDS) {
      await icon.click();
      await expect(
        dialog.getByRole("img", { name: "QR code of the preview's address" }),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Stop Phone Preview" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(icon).toHaveCount(0);
    }
  });
}

// New and Open fold into the Menu's File below 960 px, or below 1024 px while Advanced mode's mark
// takes room in the bar (#1749): Simple, the default, keeps them in a 1000 px bar.
test("keeps New and Open in a 1000 px title bar in Simple mode, and folds them in Advanced (#1749)", async ({
  app,
}) => {
  await sizeWindow(app, 1000, 700, 1000);
  const banner = page.getByRole("banner");
  const newSite = banner.getByRole("button", { name: /^New Site/ });
  const openSite = banner.getByRole("button", { name: /^Open Site/ });
  const mark = banner.getByRole("button", { name: "Advanced", exact: true });
  await expect(mark).toHaveCount(0);
  await expect(newSite).toBeVisible();
  await expect(openSite).toBeVisible();

  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await expect(mark).toBeVisible();
  await expect(newSite).toBeHidden();
  await expect(openSite).toBeHidden();

  await chooseFromMenu(app, page, "View", "Use Simple Mode");
  await expect(mark).toHaveCount(0);
  await expect(newSite).toBeVisible();
});

test("folds the panel buttons into one Panels menu in a narrow title bar, ticked as shown (#1195)", async ({
  app,
}) => {
  await atTextSize(app, 1.5, 1280);
  const banner = page.getByRole("banner");
  // New and Open are in the Menu's File only, and the save status is its tick.
  await expect(banner.getByRole("button", { name: /^New Site/ })).toBeHidden();
  await expect(saveStatus(page)).toHaveAttribute("data-status", "saved");
  await expect(saveStatus(page)).toHaveText("Saved");

  await expect(banner.getByRole("button", { name: "Show or Hide Left Panels" })).toBeHidden();
  await banner.getByRole("button", { name: "Show or hide panels" }).click();
  const bottom = page.getByRole("menuitemcheckbox", { name: /^Bottom Panel/ });
  await expect(bottom).toHaveAttribute("aria-checked", "false");
  await bottom.click();
  await expect(page.getByRole("region", { name: "Bottom panel" })).toBeVisible();
  await banner.getByRole("button", { name: "Show or hide panels" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: /^Bottom Panel/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Escape");
});

/**
 * Checks the title bar with Site Check showing `count` ({@link titleBarLayout}): nothing over
 * anything else or cut off, nothing in the window controls' area, and `spare` px or more to spare.
 */
async function expectTitleBarFits(count: string, width: number, spare = 4): Promise<void> {
  // Measured again until it settles: on Linux, the window controls' overlay reports the title
  // bar's room for the window's size before a resize for a moment after it.
  await expect(async () => {
    const layout = await titleBarLayout(page, count);
    console.log(
      `[work] ${width} px title bar, "${count}": Publish ends at ${layout.publishRight.toFixed(1)} of ${layout.room} px, ${(layout.searchWidth - 140).toFixed(1)} px to spare`,
    );
    expect(titleBarFaults(layout), count).toEqual([]);
    // Half a pixel for the zoom's rounding (#1195).
    expect(layout.publishRight, count).toBeLessThanOrEqual(layout.room + 0.5);
    // The spare is what the search box has over its least, 140 px.
    expect(layout.searchWidth - 140, count).toBeGreaterThanOrEqual(spare);
  }).toPass({ timeout: 5_000 });
}

const leftStrip = () => page.getByRole("navigation", { name: "Left panels, collapsed" });
const leftPanels = () => page.getByRole("region", { name: "Left panels" });
const rightPanels = () => page.getByRole("region", { name: "Right panels" });

/** The left column, open: at its 300 px default, not the 200 px a first opening gave (#1166). */
async function expectLeftOpen(): Promise<void> {
  const left = leftPanels();
  await expect(left).toBeVisible();
  await expect.poll(async () => (await left.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(299);
  await expect(rightPanels()).toBeHidden();
  await expect.poll(zoomPercent).toBeGreaterThanOrEqual(50);
}

test("folds the right column when the left one opens there, the page at half or more (#1166)", async ({
  app,
}) => {
  await chooseFromMenu(app, page, "View", "Show or Hide Left Panels");
  await expectLeftOpen();
});

test("opens the left column from its strip at its full width, folding the right (#1166)", async () => {
  await leftStrip().getByRole("button", { name: "Add" }).click();
  await expectLeftOpen();
  // The focus on the panel's tab, not left on the page as its button goes with the strip (#1742).
  await expect(leftPanels().getByRole("tab", { name: "Add" })).toBeFocused();
});

test("opens a panel from the strip by keyboard, its tab taking the focus (#1742)", async () => {
  await leftStrip().getByRole("button", { name: "Undo History" }).focus();
  await page.keyboard.press("Enter");
  await expectLeftOpen();
  const tab = leftPanels().getByRole("tab", { name: "Undo History" });
  await expect(tab).toBeFocused();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
});

test("opens the left column from its strip's own button, folding the right (#1412)", async () => {
  await leftStrip().getByRole("button", { name: "Show Left Panels" }).click();
  await expectLeftOpen();
});

/** `app`'s window's content made `width` × 600, as dragging its edge would. */
const resizeTo = (app: ElectronApplication, width: number) => sizeWindow(app, width, 600, width);

/** Both side columns open in `app`'s wide window, by the person: their layout, saved. */
async function openBothWide(app: ElectronApplication): Promise<number> {
  await resizeTo(app, 1440);
  await chooseFromMenu(app, page, "View", "Show or Hide Left Panels");
  await expect(leftPanels()).toBeVisible();
  await expect(rightPanels()).toBeVisible();
  return (await leftPanels().boundingBox())?.width ?? 0;
}

test("folds the left column as a window with both open is made small, and opens it again once wide (#1742)", async ({
  app,
}) => {
  const width = await openBothWide(app);

  await resizeTo(app, 960);
  await expect(leftStrip()).toBeVisible();
  await expect(rightPanels()).toBeVisible();
  await expect.poll(zoomPercent).toBeGreaterThanOrEqual(50);

  // The person's layout back, the left column at the width it had.
  await resizeTo(app, 1440);
  await expect(leftPanels()).toBeVisible();
  await expect(rightPanels()).toBeVisible();
  await expect
    .poll(async () => Math.round((await leftPanels().boundingBox())?.width ?? 0))
    .toBe(Math.round(width));
});

// The right column the left's opening folds is folded for the window, not by the person: it opens
// again once the window is wide, and the layout saved keeps it open, as the person left it.
for (const [way, openLeft] of [
  ["its strip's Add", () => leftStrip().getByRole("button", { name: "Add" }).click()],
  [
    "Show or Hide Left Panels",
    (app: ElectronApplication) => chooseFromMenu(app, page, "View", "Show or Hide Left Panels"),
  ],
] as const) {
  test(`opens both columns again once wide, and after a restart, the left opened small with ${way} (#1742)`, async ({
    app: firstApp,
    relaunch,
  }) => {
    let app = firstApp;
    await openBothWide(app);
    await expect.poll(() => savedColumns()?.["right"] ?? 0).toBeGreaterThan(10);
    const wide = savedColumns();

    await resizeTo(app, 960);
    await expect(leftStrip()).toBeVisible();
    await openLeft(app);
    await expectLeftOpen();
    if (way === "Show or Hide Left Panels") {
      // A command's change is saved: the left open as it is now, the right as the person left it.
      await expect.poll(() => savedColumns()?.["left"]).not.toBe(wide?.["left"]);
    }
    expect(savedColumns()?.["right"]).toBe(wide?.["right"]);

    await resizeTo(app, 1440);
    await expect(leftPanels()).toBeVisible();
    await expect(rightPanels()).toBeVisible();

    // The app closed and started again on the same site, its user data kept (test.ts).
    ({ app, page } = await relaunch({ site: true, args: [sitePath] }));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
    await resizeTo(app, 1440);
    await expect(leftPanels()).toBeVisible();
    await expect(rightPanels()).toBeVisible();
  });
}

test("doesn't fold and open again as the window is dragged back and forth across 1100 px (#1742)", async ({
  app,
}) => {
  await openBothWide(app);
  await resizeTo(app, 1090);
  await expect(leftStrip()).toBeVisible();
  // Back over the line, within the leeway, and below it again: folded throughout.
  for (const width of [1110, 1095, 1120, 1090, 1115]) {
    await resizeTo(app, width);
    await expect(leftStrip()).toBeVisible();
  }
  await resizeTo(app, 1440);
  await expect(leftPanels()).toBeVisible();
});

test("moves the keyboard's focus from the column it folds to the button that opens it (#1742)", async ({
  app,
}) => {
  await openBothWide(app);
  await leftPanels().getByRole("button", { name: "Hide Left Panels" }).focus();

  await resizeTo(app, 960);

  await expect(leftStrip().getByRole("button", { name: "Show Left Panels" })).toBeFocused();
});
