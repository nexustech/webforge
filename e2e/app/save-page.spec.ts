import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { mainLogPath } from "../app-output.js";
import { LOOK_WAIT, timeForRun } from "./budget.js";
import { editor } from "./editor.js";
import { userDataOf, type WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// Save Page as Image… and Save Page as PDF… (5.22, OL-9): the page shown, as Preview builds it,
// drawn by the main process in a hidden window of its own at the canvas's device width.

/**
 * Waits for the save's own words: "Saved …", or the app's message that it couldn't, which fails
 * the test with the steps the app's log names as having taken too long (#1508), never a bare
 * timeout. Each step has 20 s and one more go in a fresh window, so a save that hangs twice still
 * says so within the 3 minutes drawing has: these tests' small site is built in seconds.
 */
async function savedOrFailed(app: WebforgeApp, page: Page, name: string): Promise<void> {
  const saved = page.getByText(`Saved “${name}”`);
  const failed = page.getByText(/couldn't (draw the page|make the PDF)/);
  await expect(saved.or(failed)).toBeVisible({ timeout: 150_000 });
  if (await saved.isVisible()) return;
  // Webforge's user data, the fixture's (test.ts): its log names the step of a drawing that took
  // too long (#1508).
  const log = mainLogPath(await userDataOf(app));
  const steps =
    log === undefined
      ? "main's log isn't in the user data folder on this system"
      : ((existsSync(log) ? readFileSync(log, "utf8").match(/timeout-[a-z]+/g) : null)?.join(
          ", ",
        ) ?? "no step logged");
  throw new Error(
    `The app couldn't save ${name}: ${await failed.first().textContent()} (took too long: ${steps})`,
  );
}

/** A PNG's width and height, from its header. */
const pngSize = (data: Buffer) => ({ width: data.readUInt32BE(16), height: data.readUInt32BE(20) });

test("saves the page shown as one picture of all of it, at Mobile's width, and as a PDF", async ({
  app,
  page,
  folder,
}) => {
  // Two saves, each with its steps' time and one more go (#1508).
  test.slow();
  // Longer than any window: four Heroes after the starter page's own sections.
  const { left } = editor(page);
  await left.getByRole("tab", { name: "Add", exact: true }).click();
  await left.getByRole("tab", { name: "Sections" }).click();
  for (let hero = 0; hero < 4; hero += 1) {
    await left
      .getByRole("list", { name: "All sections" })
      .getByRole("button", { name: "Hero" })
      .click();
  }
  await chooseFromMenu(app, page, "View", "Mobile View");

  // In the test's own folder (test.ts), removed once the app has closed (#2342).
  const image = join(folder, "Home.png");
  await stubFileDialogs(app, image);
  await chooseFromMenu(app, page, "File", "Save Page as Image");
  await savedOrFailed(app, page, "Home.png");
  const png = readFileSync(image);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  const size = pngSize(png);
  expect(size.width).toBe(375);
  // All of the page, not only what a window shows of it.
  const windowHeight = await page.evaluate(() => window.innerHeight);
  expect(size.height).toBeGreaterThan(Math.max(windowHeight, 900));

  const pdf = join(folder, "Home.pdf");
  await stubFileDialogs(app, pdf);
  await chooseFromMenu(app, page, "File", "Save Page as PDF");
  await savedOrFailed(app, page, "Home.pdf");
  expect(readFileSync(pdf).subarray(0, 5).toString()).toBe("%PDF-");
});

test("writes nothing when the save dialog is cancelled", async ({ app, page, folder }) => {
  await app.evaluate(({ dialog }) => {
    Object.assign(dialog, { showSaveDialog: async () => ({ canceled: true, filePath: "" }) });
  });
  await chooseFromMenu(app, page, "File", "Save Page as Image");
  // Enabled again once it's done, with nothing said and nothing written.
  await chooseFromMenu(app, page, "File", "Save Page as PDF");
  await expect(page.getByText(/^Saved /)).toHaveCount(0, { timeout: LOOK_WAIT });
  expect(readdirSync(folder)).toEqual([]);
});

test("says how far a save has come, and Cancel stops it with no file; the next one is saved", async ({
  app,
  page,
  folder,
}) => {
  // Two saves, each of which starts the preview's worker and builds the site first.
  test.slow();
  // The PDF's print never answers, until the test lets it (#2909).
  await app.evaluate(({ app: electronApp }) => {
    const held = globalThis as { holdPrints?: boolean };
    held.holdPrints = true;
    electronApp.on("web-contents-created", (_event, contents) => {
      const print = contents.printToPDF.bind(contents);
      contents.printToPDF = (options) =>
        held.holdPrints === true ? new Promise(() => undefined) : print(options);
    });
  });
  const pdf = join(folder, "Home.pdf");
  await stubFileDialogs(app, pdf);
  await chooseFromMenu(app, page, "File", "Save Page as PDF");

  const notice = page.getByRole("listitem").filter({ hasText: /Saving the page…|Cancelling…/ });
  await expect(notice).toContainText("Drawing the page", { timeout: timeForRun(30_000) });
  await notice.getByRole("button", { name: "Cancel" }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByText(/couldn't (draw the page|make the PDF)/)).toHaveCount(0);
  expect(readdirSync(folder)).toEqual([]);

  // Straight away, with no preview open in the browser: a new server, at another address, which
  // nothing of the save before may keep the page from (#2577).
  await app.evaluate(() => {
    (globalThis as { holdPrints?: boolean }).holdPrints = false;
  });
  await chooseFromMenu(app, page, "File", "Save Page as PDF");
  await savedOrFailed(app, page, "Home.pdf");
  expect(readFileSync(pdf).subarray(0, 5).toString()).toBe("%PDF-");
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
});
