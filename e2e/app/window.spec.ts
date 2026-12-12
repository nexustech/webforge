import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { editor } from "./editor.js";
import { APP_START_TIMEOUT_MS, type WebforgeApp } from "./launch.js";
import { CANVAS_AREA } from "./selectors.js";
import { expect, test } from "./test.js";

// A roomy canvas (ADR 0008): the window starts maximised and remembers how it was left, side
// columns are narrow and show one panel at a time, and the canvas stays usable at 1280 px.

/** Waits for the editor's left column, as the app's first screen shows it. */
async function editorShown(page: Page): Promise<void> {
  await expect(editor(page).left).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
}

/** "maximised" while the window is, "not maximised" while it isn't, or "no window". */
const windowState = (app: WebforgeApp) =>
  app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window === undefined) return "no window";
    return window.isMaximized() ? "maximised" : "not maximised";
  });

const isMaximized = async (app: WebforgeApp) => (await windowState(app)) === "maximised";

/** Where `app` keeps its user data: the fixture's (test.ts), whose preferences hold the window's. */
const userDataOf = (app: WebforgeApp) =>
  app.evaluate(({ app: electron }) => electron.getPath("userData"));

/** The window's size and state as the preferences in `userData` keep them, or null. */
const savedWindow = (
  userData: string,
): { maximized?: boolean; bounds?: { width: number } } | null => {
  const file = join(userData, "preferences.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).window ?? null) : null;
};

const widthOf = async (page: Page, selector: string) =>
  (await page.locator(selector).boundingBox())?.width ?? 0;

test.describe("window and canvas size", () => {
  test.describe(() => {
    // Without a window manager (Linux CI's virtual display) a window can't be maximised: skipped
    // before the fixture launches the app.
    test.skip(process.platform === "linux", "maximising needs a window manager");

    test("starts maximised", async ({ app, page }) => {
      await editorShown(page);
      await expect.poll(() => windowState(app)).toBe("maximised");
    });
  });

  test("shows one panel per side column, in a narrow column", async ({ page }) => {
    await editorShown(page);
    const { left, right } = editor(page);
    for (const column of [left, right]) {
      if ((await column.count()) === 0) {
        continue;
      }
      // The column's own tab panel, not those of a panel's own tabs (Add's Sections, Elements).
      await expect(
        column.locator('[data-slot="tabs"]').first().locator(':scope > [role="tabpanel"]:visible'),
      ).toHaveCount(1);
      const width = (await column.boundingBox())?.width ?? 0;
      expect(width).toBeGreaterThan(190);
      expect(width).toBeLessThan(370);
    }
  });

  test("keeps the canvas usable in a 1280 × 800 window, and remembers that size", async ({
    app,
    page,
    relaunch,
  }) => {
    await editorShown(page);
    const userData = await userDataOf(app);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
    await expect.poll(() => windowState(app)).not.toBe("maximised");
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window?.setBounds({ x: 40, y: 40, width: 1280, height: 800 });
      // Programmatic changes don't report "resized"; the person's do.
      window?.emit("resized");
    });
    // Half the window or more: two 300 px side columns (#1007) leave about 680 px, well over the
    // 40% ADR 0008 keeps for it.
    await expect.poll(() => widthOf(page, CANVAS_AREA)).toBeGreaterThan(640);
    await expect.poll(() => savedWindow(userData)?.bounds?.width).toBe(1280);
    expect(savedWindow(userData)?.maximized).toBe(false);

    // Closed and opened again on the same user data, which keeps the window's size.
    const reopened = await relaunch();
    await editorShown(reopened.page);

    expect(await isMaximized(reopened.app)).toBe(false);
    const width = await reopened.app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getBounds().width,
    );
    expect(width).toBe(1280);
  });
});
