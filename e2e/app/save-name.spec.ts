import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication } from "@playwright/test";
import { APP_START_TIMEOUT_MS, waitForCanvas } from "./launch.js";
import { answerSystemBox } from "./system-box.js";
import { expect, test } from "./test.js";

// A new site saved under a name typed without its ending (#3208): the system's save dialog, which
// doesn't know of the file with the ending, gives the name back as typed and asks nothing. Both of
// the system's windows are stubbed; `dialogs.test.ts` has every other file that's saved.

test.use({ launch: { site: false } });

/** Answers the save dialog with each of `answers` in turn: a path, or null for Cancel. */
const answerSaves = (app: ElectronApplication, answers: readonly (string | null)[]) =>
  app.evaluate(({ dialog }, answers) => {
    const offered: (string | undefined)[] = [];
    Object.assign(globalThis, { e2eNamesOffered: offered });
    Object.assign(dialog, {
      showSaveDialog: async (...args: unknown[]) => {
        offered.push((args.at(-1) as { defaultPath?: string }).defaultPath);
        const answer = answers[offered.length - 1];
        if (answer === undefined) throw new Error("The save dialog was shown once too often");
        return { canceled: answer === null, filePath: answer ?? "" };
      },
    });
  }, answers);

const namesOffered = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { e2eNamesOffered: string[] }).e2eNamesOffered);

test("asks before a new site replaces the file its name has once .wforge is added (#3208)", async ({
  app,
  page,
  folder,
}) => {
  const typed = join(folder, "bakery.com");
  const first = `${typed}.wforge`;
  const theirs = "the first site's file";
  writeFileSync(first, theirs);

  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await page
    .getByRole("button", { name: "Choose a Template Yourself…", exact: true })
    .first()
    .click();
  const newSite = page.getByRole("dialog", { name: "New Site" });
  const siteName = newSite.getByRole("textbox", { name: "Site name" });
  await siteName.fill("Rosa's Bakery");

  // Choose Another Name…, then Cancel in the save dialog that comes back: nothing has happened.
  await answerSaves(app, [typed, null]);
  const keeping = await answerSystemBox(app, "Choose Another Name…");
  await newSite.getByRole("button", { name: "Create" }).click();
  await expect.poll(() => namesOffered(app)).toEqual(["Rosa's Bakery.wforge", first]);
  expect(await keeping.asked()).toEqual([
    {
      message: "There's already a file called “bakery.com.wforge” in this folder",
      detail:
        "Webforge adds “.wforge” to the name you typed. If you replace the file, you can't get it back.",
      buttons: ["Choose Another Name…", "Replace"],
    },
  ]);
  await expect(newSite.getByRole("button", { name: "Create" })).toBeEnabled();
  await expect(siteName).toHaveValue("Rosa's Bakery");
  expect(readFileSync(first, "utf8")).toBe(theirs);
  expect(readdirSync(folder)).toEqual(["bakery.com.wforge"]);

  // Replace: the new site is made there, and opens.
  await answerSaves(app, [typed]);
  await answerSystemBox(app, "Replace");
  await newSite.getByRole("button", { name: "Create" }).click();
  await waitForCanvas(page);
  await expect(page.getByText(/^Saved as “bakery\.com\.wforge” in /)).toBeVisible();
  expect(readFileSync(first).subarray(0, 15).toString()).toBe("SQLite format 3");
});
