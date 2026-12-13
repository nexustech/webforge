import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { editor } from "./editor.js";
import { sizeWindow, titleBarFaults, titleBarLayout } from "./fits.js";
import { userDataOf, waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { saveStatus } from "./save-status.js";
import { LEFT_PANELS, RIGHT_PANELS } from "./selectors.js";
import { stubFileDialogs } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// The smallest window there is, 960 × 600 (#1166): a site opened there for the first time shows
// its page at a size to read, with the left column as its strip, and a side column opened there
// folds the other instead of squeezing the page. A window made that small with both columns open
// folds the left, and opens it again once wide (#1742).

/** The test's window: the fixture's (test.ts), or the relaunched app's after a restart. */
let page: Page;
/** The app's user data, the test's own (test.ts), kept across a restart. */
let userData: string;
/** The site the test makes, in the test's folder (test.ts). */
let sitePath: string;

/** The fixture (test.ts), each test's app launched without a site, on the start screen. */
const test = fixture.extend({
  launch: async ({ launch }, use) => {
    await use({ ...launch, site: false });
  },
});

test.beforeEach(async ({ app, page: start, folder }) => {
  page = start;
  // Where `savedColumns` reads the preferences.
  userData = await userDataOf(app);
  sitePath = join(folder, "Bakery.wforge");
  // The start screen first, made small, so the site opens at that size: its first layout.
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible();
  await sizeWindow(app, page, { width: 960, height: 600 });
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

const toolbar = () => editor(page).toolbar;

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
  // Wide enough for the menus' titles; as short as a small laptop's screen allows.
  await sizeWindow(app, page, { width: 1280, height: 700 });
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
 * screen is stood in for by lowering the window's least, as only the window's width matters here:
 * `sizeWindow` (fits.ts) lowers it, and sets it again until the window is that wide, as the app
 * sets its least as the text size changes, maybe after it was lowered (#1293). The zoom is pressed
 * with View's keys, so the editor draws it (#2256, #2274). Returns the page's width in CSS px.
 */
async function atTextSize(app: ElectronApplication, zoom: number, screen: number): Promise<number> {
  const width = Math.min(Math.round(960 * zoom), screen);
  await sizeWindow(app, page, { width, height: 700, zoom });
  return Math.floor(width / zoom);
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
    // The zoom pressed with View's keys, so the editor draws it (#2256, #2274).
    await sizeWindow(app, page, { width, height, zoom });
    const css = Math.floor(width / zoom);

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
  await sizeWindow(app, page, { width: 1000, height: 700 });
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
  await expect(editor(page).drawer).toBeVisible();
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

const leftStrip = () => editor(page).leftStrip;
const leftPanels = () => editor(page).left;
const rightPanels = () => editor(page).right;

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

/** When `resizeTo` last had the page at its size, for {@link layoutSeen}. */
let sizedAt = 0;

/**
 * `app`'s window's content made `width` × 600, as dragging its edge would. The page counts its
 * `resize` events from here, for {@link layoutSeen}.
 */
async function resizeTo(app: ElectronApplication, width: number): Promise<void> {
  await page.evaluate(() => {
    const counted = window as Window & { e2eResizes?: number };
    if (counted.e2eResizes === undefined) {
      window.addEventListener("resize", () => {
        counted.e2eResizes = (counted.e2eResizes ?? 0) + 1;
      });
    }
    counted.e2eResizes = 0;
  });
  await sizeWindow(app, page, { width, height: 600 });
  sizedAt = Date.now();
}

/**
 * The side columns as the page shows them, then what the window had been through: one line,
 * which a fold that fails prints whole, saying what it saw (#2421, anti-pattern 20):
 * - each column's width in px, `strip` when folded to a strip with a width, or `neither`;
 * - the page's width, its `resize` events since the last `resizeTo`, the time since that one had
 *   the page at its size, and `document.visibilityState`;
 * - main's window: visible, minimised and focused (a hidden one draws nothing, e2e/README.md).
 *
 * The columns are read in one go in the page, never waiting, so a column folding while it's read
 * can't throw. The page and main are read apart, so one that can't be read still leaves the
 * other's half, and its reason. A page that can't be read makes a line that matches nothing, so
 * the poll tries again, where a throw would end it at once and print none of this; main's half
 * is only reported.
 */
async function layoutSeen(app: ElectronApplication): Promise<string> {
  const [inPage, inMain] = await Promise.allSettled([
    page.evaluate(
      ({ left, right }) => {
        // Shown, not merely in the layout: `visibility: hidden` counts as hidden too.
        const shown = (element: Element | null) =>
          element?.checkVisibility({ visibilityProperty: true }) === true;
        const seen = (label: string) => {
          const open = document.querySelector(`section[aria-label="${CSS.escape(label)}"]`);
          if (shown(open)) return Math.round(open?.getBoundingClientRect().width ?? 0);
          const strip = document.querySelector(
            `nav[aria-label="${CSS.escape(`${label}, collapsed`)}"]`,
          );
          if (!shown(strip)) return "neither";
          return (strip?.getBoundingClientRect().width ?? 0) > 0 ? "strip" : "a strip of no width";
        };
        const resizes = (window as Window & { e2eResizes?: number }).e2eResizes;
        return `left ${seen(left)}, right ${seen(right)} | the page ${window.innerWidth} px wide, ${resizes ?? "not counted"} resizes, ${document.visibilityState}`;
      },
      // The names, not editor(page)'s locators, as this reads the page from inside it (#2441).
      { left: LEFT_PANELS, right: RIGHT_PANELS },
    ),
    app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows()[0];
      return main === undefined
        ? "no window"
        : JSON.stringify({
            visible: main.isVisible(),
            minimised: main.isMinimized(),
            focused: main.isFocused(),
          });
    }),
  ]);
  const said = (result: PromiseSettledResult<string>) =>
    result.status === "fulfilled"
      ? result.value
      : `unreadable (${result.reason instanceof Error ? result.reason.message : String(result.reason)})`;
  return `${said(inPage)}, ${Date.now() - sizedAt} ms after resizeTo; the window ${said(inMain)}`;
}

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

  // Each step polls the layout as one line, so a failure names the columns and the window (#2421).
  await resizeTo(app, 960);
  await expect.poll(() => layoutSeen(app)).toMatch(/^left strip, right [1-9]\d* \|/);
  await expect.poll(zoomPercent).toBeGreaterThanOrEqual(50);

  // The person's layout back, the left column at the width it had.
  await resizeTo(app, 1440);
  await expect
    .poll(() => layoutSeen(app))
    .toMatch(new RegExp(String.raw`^left ${Math.round(width)}, right [1-9]\d* \|`));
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
    await expect.poll(() => savedColumns()?.right ?? 0).toBeGreaterThan(10);
    const wide = savedColumns();

    await resizeTo(app, 960);
    await expect(leftStrip()).toBeVisible();
    await openLeft(app);
    await expectLeftOpen();
    if (way === "Show or Hide Left Panels") {
      // A command's change is saved: the left open as it is now, the right as the person left it.
      await expect.poll(() => savedColumns()?.left).not.toBe(wide?.left);
    }
    expect(savedColumns()?.right).toBe(wide?.right);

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
