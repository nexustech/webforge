import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { editor } from "./editor.js";
import { APP_START_TIMEOUT_MS, type WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { expect, test } from "./test.js";

// The window shell (1.2): panel sizes and the theme are remembered per person, across restarts.

/** The test's window: the fixture's (test.ts), or the relaunched app's after a restart. */
let page: Page;
/**
 * The app's user data, which `savedPreferences` reads: the fixture's (test.ts), as the app gives
 * its path, and kept across a restart.
 */
let userData: string;

/** Where `app` keeps its user data. */
const userDataOf = (app: WebforgeApp) =>
  app.evaluate(({ app: electron }) => electron.getPath("userData"));

/** The editor started: its left panels, and the canvas's page (the fixture waited for the canvas). */
async function expectStarted(): Promise<void> {
  await expect(editor(page).left).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
  await expect(editor(page).canvas.locator("h1")).toBeVisible();
}

// The canvas takes the focus once its page has loaded, which closes a menu opened before then: the
// fixture's window has it waited for.
test.beforeEach(async ({ app, page: window }) => {
  page = window;
  userData = await userDataOf(app);
  await expectStarted();
});

/**
 * The app closed and started again on the same user data, as a person quits and opens it again
 * (test.ts), checked as at its start: the app from then on.
 */
async function restart(
  relaunch: () => Promise<{ readonly app: WebforgeApp; readonly page: Page }>,
): Promise<WebforgeApp> {
  const started = await relaunch();
  page = started.page;
  // The same user data: the relaunch keeps it.
  userData = await userDataOf(started.app);
  await expectStarted();
  return started.app;
}

/**
 * Runs a View menu command, once a menu an earlier one closed has gone: while it's still closing,
 * "View" also matches its items ("Desktop View").
 */
async function viewMenu(app: WebforgeApp, name: string): Promise<void> {
  await expect(page.getByRole("menu")).toHaveCount(0);
  await chooseFromMenu(app, page, "View", name);
}

/** `region`'s width or height: 0 when it's hidden. */
const regionSize = async (region: Locator, side: "width" | "height") => {
  if (!(await region.isVisible())) return 0;
  // Hidden just after the check, as a column collapses: don't wait for it to come back.
  return (await region.boundingBox({ timeout: 250 }).catch(() => null))?.[side] ?? 0;
};

/** The left column's width; a collapsed one hides its panels (it shows a strip of icons). */
const leftWidth = () => regionSize(editor(page).left, "width");

/**
 * Drags the separator named `name` as a quick hand does (#1918): pressed on its middle, its first
 * move lands well inside the canvas's page frame, off the separator's 10 px grab area at once, then
 * on `by` px further in 20 steps, and let go. Checks the first move's point is on the frame, so the
 * drag tests what it says.
 */
async function dragOntoCanvas(name: string, towards: "left" | "right" | "up", by: number) {
  const handle = await page.getByRole("separator", { name, exact: true }).boundingBox();
  const frame = await editor(page).canvas.owner().boundingBox();
  if (handle === null || frame === null) throw new Error(`no ${name} or no canvas frame`);
  const vertical = towards === "up";
  const start = vertical
    ? { x: frame.x + frame.width / 2, y: handle.y + handle.height / 2 }
    : { x: handle.x + handle.width / 2, y: frame.y + frame.height / 2 };
  const first = {
    left: { x: frame.x + frame.width - 12, y: start.y },
    right: { x: frame.x + 12, y: start.y },
    up: { x: start.x, y: frame.y + frame.height - 12 },
  }[towards];
  expect(Math.abs(first.x - start.x) + Math.abs(first.y - start.y)).toBeGreaterThan(5);
  const onFrame = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
    first,
  );
  expect(onFrame, "the first move lands on the canvas's page frame").toBe("IFRAME");
  const last = {
    left: { x: first.x - by, y: first.y },
    right: { x: first.x + by, y: first.y },
    up: { x: first.x, y: first.y - by },
  }[towards];
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(first.x, first.y);
  await page.mouse.move(last.x, last.y, { steps: 20 });
  await page.mouse.up();
}

const savedPreferences = (): { panelLayout?: Record<string, unknown>; theme?: string } => {
  const file = join(userData, "preferences.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
};

test.describe("window layout", () => {
  test("puts Add, then Undo History, Version History and the Assistant, in the left column", async () => {
    const left = editor(page).left;
    // The column's own tabs, not the Add panel's Sections and Elements: icons, named by their
    // panels' titles (#898).
    const tabs = left.getByRole("tablist").first().getByRole("tab");
    await expect(tabs).toHaveCount(4);
    for (const [at, name] of ["Add", "Undo History", "Version History", "Assistant"].entries()) {
      await expect(tabs.nth(at)).toHaveAccessibleName(name);
      await expect(tabs.nth(at)).toHaveText("");
    }
    await expect(left.getByRole("tab", { name: "Add" })).toHaveAttribute("aria-selected", "true");
    await left.getByRole("tab", { name: "Undo History" }).click();
    await expect(left.getByText("Opened page")).toBeVisible();
  });

  test("keeps a resized column's width after a restart", async ({ relaunch }) => {
    const before = await leftWidth();
    const separator = page.getByRole("separator", { name: "Resize the left panels", exact: true });
    await separator.focus();
    for (let step = 0; step < 5; step += 1) {
      await page.keyboard.press("ArrowRight");
    }
    await expect.poll(leftWidth).toBeGreaterThan(before + 20);
    const resized = await leftWidth();
    await expect.poll(() => savedPreferences().panelLayout?.["shell.columns"]).toBeDefined();

    await restart(relaunch);

    await expect.poll(leftWidth).toBeGreaterThan(resized - 3);
    expect(await leftWidth()).toBeLessThan(resized + 3);
  });

  test("keeps Layers' share of the left column after a restart; Reset Panels gives 60/40 back", async ({
    relaunch,
  }) => {
    // Layers' part of the left column's height, under the tabs (ADR 0011).
    const share = async () => {
      const tabs = await page.locator('[data-panel][id="tabs"]').boundingBox();
      const lower = await page.locator('[data-panel][id="lower"]').boundingBox();
      return tabs === null || lower === null ? 0 : lower.height / (tabs.height + lower.height);
    };
    await expect.poll(share).toBeCloseTo(0.4, 1);
    await page.getByRole("separator", { name: "Resize Layers", exact: true }).focus();
    for (let step = 0; step < 10; step += 1) {
      await page.keyboard.press("ArrowUp");
    }
    await expect.poll(share).toBeGreaterThan(0.45);
    const resized = await share();
    await expect.poll(() => savedPreferences().panelLayout?.["shell.left"]).toBeDefined();

    const restarted = await restart(relaunch);

    await expect.poll(share).toBeCloseTo(resized, 2);
    await viewMenu(restarted, "Reset Panels");
    await expect.poll(share).toBeCloseTo(0.4, 2);
  });

  test("hides and shows the left panels from the title bar", async () => {
    const toggle = page.getByRole("button", { name: "Show or Hide Left Panels" });
    await toggle.click();
    await expect.poll(leftWidth).toBeLessThan(2);
    await toggle.click();
    await expect.poll(leftWidth).toBeGreaterThan(150);
  });

  test("leaves a strip of panel icons when a column is collapsed, which opens it at a panel (UX-13)", async () => {
    const toggle = page.getByRole("button", { name: "Show or Hide Left Panels" });
    await toggle.click();
    const strip = page.getByRole("navigation", { name: "Left panels, collapsed" });
    // Its own button that opens it (#1412), then the panels' icons: Layers too, from the column's
    // lower pane (ADR 0011), and the Assistant (6.9c).
    await expect(strip.getByRole("button")).toHaveText(["", "", "", "", "", ""]);
    await expect(strip.getByRole("button").first()).toHaveAccessibleName("Show Left Panels");
    await expect(strip.getByRole("button", { name: "Add" })).toBeVisible();
    await expect(strip.getByRole("button", { name: "Layers" })).toBeVisible();

    await strip.getByRole("button", { name: "Undo History" }).click();

    await expect(strip).toHaveCount(0);
    const left = editor(page).left;
    await expect(left.getByRole("tab", { name: "Undo History" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect.poll(leftWidth).toBeGreaterThan(150);
  });

  test("collapses each part from its own button and opens it again where it was (#1412)", async () => {
    const left = editor(page).left;
    await left.getByRole("tab", { name: "Version History" }).click();
    await left.getByRole("button", { name: "Hide Left Panels" }).click();
    await expect.poll(leftWidth).toBeLessThan(2);

    // The strip's button opens the column on the panel it last showed.
    await page
      .getByRole("navigation", { name: "Left panels, collapsed" })
      .getByRole("button", { name: "Show Left Panels" })
      .click();
    await expect.poll(leftWidth).toBeGreaterThan(150);
    await expect(left.getByRole("tab", { name: "Version History" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await left.getByRole("tab", { name: "Add" }).click();

    // From the keyboard: the focus goes to the button that undoes the one pressed, which went
    // with its part or its strip.
    const right = editor(page).right;
    const hideRight = right.getByRole("button", { name: "Hide Right Panels" });
    await hideRight.focus();
    await page.keyboard.press("Enter");
    await expect(right).toBeHidden();
    const showRight = page
      .getByRole("navigation", { name: "Right panels, collapsed" })
      .getByRole("button", { name: "Show Right Panels" });
    await expect(showRight).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(right).toBeVisible();
    await expect(hideRight).toBeFocused();

    // The bottom panel: a bar while it's collapsed, its button at the end of its tabs when open.
    const bottom = editor(page).drawer;
    const bar = page.getByRole("navigation", { name: "Bottom panel, collapsed" });
    await expect(bottom).toBeHidden();
    await bar.getByRole("button", { name: "Show Bottom Panel" }).click();
    await expect(bottom).toBeVisible();
    await expect(bar).toHaveCount(0);
    await expect(bottom.getByRole("button", { name: "Hide Bottom Panel" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(bottom).toBeHidden();
    await expect(bar.getByRole("button", { name: "Show Bottom Panel" })).toBeFocused();
  });

  test("hides and shows the right panels with Ctrl+Alt+Shift+B (#1412)", async () => {
    const right = editor(page).right;
    await expect(right).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Alt+Shift+B");
    await expect(right).toBeHidden();
    await expect(page.getByRole("navigation", { name: "Right panels, collapsed" })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Alt+Shift+B");
    await expect(right).toBeVisible();
    // The left panels keep their own key.
    await expect(editor(page).left).toBeVisible();
  });

  test("switches to the light theme and remembers it", async ({ app, relaunch }) => {
    await viewMenu(app, "Use Light Appearance");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect.poll(() => savedPreferences().theme).toBe("light");

    await restart(relaunch);

    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("keeps a column's or the bottom panel's drag whose first move lands on the canvas (#1918)", async () => {
    const left = await leftWidth();
    await dragOntoCanvas("Resize the left panels", "right", 60);
    await expect.poll(leftWidth).toBeGreaterThan(left + 40);
    // A press that doesn't move still leaves the column as it is, and a double-click still gives
    // it its default width back: holding the pointer from the press changes neither.
    const widened = await leftWidth();
    const edge = page.getByRole("separator", { name: "Resize the left panels", exact: true });
    await edge.click();
    // Two frames on, a change the click made would be drawn.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    expect(Math.abs((await leftWidth()) - widened)).toBeLessThan(2);
    await edge.dblclick();
    await expect.poll(leftWidth).toBeLessThan(widened - 30);

    const right = await regionSize(editor(page).right, "width");
    await dragOntoCanvas("Resize the right panels", "left", 60);
    await expect.poll(() => regionSize(editor(page).right, "width")).toBeGreaterThan(right + 40);

    // The bottom panel, collapsed: its edge is at the canvas's foot, and a drag up opens it.
    await expect(editor(page).drawer).toBeHidden();
    await dragOntoCanvas("Resize the bottom panel", "up", 120);
    await expect.poll(() => regionSize(editor(page).drawer, "height")).toBeGreaterThan(60);
  });
});
