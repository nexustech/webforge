import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { shortLimit } from "@webforge/test-run/limits";
import { timeForRun } from "./budget.js";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { hiddenWindows, watchHiddenWindows } from "./hidden-windows.js";
import type { WebforgeApp } from "./launch.js";
import { ownComponent, storedOwn } from "./own-components.js";
import { answerQuestion } from "./questions.js";
import { CANVAS_AREA } from "./selectors.js";
import { exportFromEditor, readSite, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// Adding a section from a file (C7, #2165), in the real app: picked, checked, and in the site only
// once its code is kept; and one that came with a site, whose code is kept from the Edit panel.

const CARD = ownComponent(
  "return <div><h2>{title}</h2><RichText value={blurb} /><form><input /></form></div>;",
  "",
  "Price card",
);

/** A newer file of it, which shows one thing more. */
const NEWER = CARD.replace("<form>", "<p>Baked today</p><form>");

/** How long a check may take: a compiler and a hidden view start for the first. */
const CHECK = { timeout: timeForRun(30_000) };

const dialogOf = (page: Page) => page.getByRole("dialog", { name: "Add from a File" });

/** Picks `source` with Add from a File…, as a file called `name` in `folder`. */
async function pick(app: WebforgeApp, page: Page, folder: string, name: string, source: string) {
  const path = join(folder, name);
  writeFileSync(path, source);
  await stubFileDialogs(app, path);
  await page.getByRole("button", { name: "Add from a File…" }).click();
}

test("adds a section from its file once its code is kept, draws it, and exports it", async ({
  app,
  page,
  folder,
}) => {
  const { left, right, canvas } = editor(page);
  // Its own group's: Recently used lists it too, once it's been placed.
  const group = left.getByRole("list", { name: "Made for your site" });
  const row = group.getByRole("button", { name: "Price card", exact: true });
  const views = await watchHiddenWindows(app, "webforge-component:");
  const components = async () => Object.values((await readSite(page))?.components ?? {});
  // Its own site's Add panel starts nothing.
  await left.getByRole("tab", { name: "Elements", exact: true }).click();
  expect(await views()).toEqual([]);

  // Checked, which starts a view, and told what's left out before the button is pressed.
  await pick(app, page, folder, "price-card.tsx", CARD);
  const dialog = dialogOf(page);
  const keep = dialog.getByRole("button", { name: "Keep the Code and Add" });
  await expect(keep).toBeVisible(CHECK);
  await expect(dialog.getByText("This has a form")).toBeInViewport({ ratio: 1 });
  expect((await views()).length).toBeGreaterThan(0);

  // Esc leaves the site as it was, and the file is asked about again.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await components()).toEqual([]);
  await page.getByRole("button", { name: "Add from a File…" }).click();
  await keep.click(CHECK);
  await expect(dialog).toHaveCount(0);

  // Its row is shown, on the tab it's on, and it's drawn where it's placed.
  await expect(row).toBeInViewport();
  await expect.poll(components).toMatchObject([{ source: CARD, kept: true }]);
  await expect(canvas.getByText("Our bread")).toHaveCount(0);
  await row.click();
  const drawn = canvas.getByRole("heading", { name: "Our bread" });
  await expect(drawn).toBeVisible(CHECK);

  // A double-click on its text goes to the text's field, as it can't be typed over on the page.
  // At its start: its line is as wide as the page, and the button to add a section is over its middle.
  await clickOnCanvas(canvas.getByText("Baked here."), {
    clickCount: 2,
    position: { x: 20, y: 10 },
  });
  await expect(right.getByText("Blurb", { exact: true })).toBeInViewport();

  // The website has it, with no form, no code of its own, and no question about its code.
  const exported = join(folder, "exported");
  await stubFileDialogs(app, exported);
  await exportFromEditor(page);
  const home = readFileSync(join(exported, "index.html"), "utf8");
  expect(home).toContain("Our bread");
  expect(home).not.toContain("<form");
  expect(home).not.toContain("defineCustomComponent");

  // Deleted, it goes from the page too, and Undo brings both back.
  await group.getByRole("button", { name: "Actions for “Price card”" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await answerQuestion(page.getByRole("alertdialog"), "Delete", "The question to delete it");
  await expect(row).toHaveCount(0);
  await expect(drawn).toHaveCount(0);
  await page.locator(CANVAS_AREA).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(row).toBeVisible();
  await expect(drawn).toBeVisible(CHECK);

  // The same file again: it's there already.
  await pick(app, page, folder, "price-card.tsx", CARD);
  await expect(dialog.getByText("“Price card” is already in this site.")).toBeVisible(CHECK);
  await page.keyboard.press("Escape");

  // A newer file of it takes its place on the page, once its code is kept; Undo brings the old back.
  await pick(app, page, folder, "newer.tsx", NEWER);
  await expect(dialog.getByText("which is on 1 page.")).toBeVisible(CHECK);
  await expect(canvas.getByText("Baked today")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Keep the Code and Replace" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(canvas.getByText("Baked today")).toBeVisible(CHECK);
  await expect(drawn).toBeVisible();
  await expect(row).toHaveCount(1);
  await page.locator(CANVAS_AREA).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(canvas.getByText("Baked today")).toHaveCount(0);
  await expect(drawn).toBeVisible(CHECK);
  await expect.poll(components).toMatchObject([{ source: CARD }]);
});

test("adds nothing from a file with mistakes, or from one that isn't code", async ({
  app,
  page,
  folder,
}) => {
  await pick(app, page, folder, "bad.tsx", `import "fs";\n${CARD}\nfetch("/a");`);
  const dialog = dialogOf(page);
  await expect(dialog.getByText("This file can't be added.")).toBeVisible(CHECK);
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await expect(dialog.getByRole("button", { name: "Keep the Code and Add" })).toHaveCount(0);

  const picture = join(folder, "shop.png");
  writeFileSync(picture, "a picture");
  await stubFileDialogs(app, picture);
  await dialog.getByRole("button", { name: "Choose Another File…" }).click();
  await expect(dialog.getByText("“shop.png” can't be added.")).toBeVisible();
  expect((await readSite(page))?.components).toEqual({});
});

test("ends the check of a file that's cancelled, so the next one's starts (#3157)", async ({
  app,
  page,
  folder,
}) => {
  const views = () => hiddenWindows(app, "webforge-component:");
  const dialog = dialogOf(page);
  // Drawing it never ends, which the check would wait 10 seconds for.
  await pick(app, page, folder, "hangs.tsx", ownComponent("while (true); return null;"));
  await expect(dialog.getByText("Checking “hangs.tsx”…")).toBeVisible();
  await expect.poll(async () => (await views()).length, CHECK).toBe(1);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  const timeout = shortLimit(5_000, "Cancel ends it, before the check's own 10 seconds would");
  await expect.poll(views, { timeout }).toEqual([]);

  await pick(app, page, folder, "price-card.tsx", CARD);
  await expect(dialog.getByRole("button", { name: "Keep the Code and Add" })).toBeVisible(CHECK);
});

const CAME_WITH = storedOwn("pricecard0000000", "Price card", "return <h2>{title}</h2>;");

test.describe("one that came with the site", () => {
  test.use({
    siteFile: {
      name: "Rosa's Bakery",
      build: (site) => {
        site.components[CAME_WITH.id] = CAME_WITH;
        site.pages[site.homePageId]?.doc.content.unshift(
          testNode(CAME_WITH.type, "price", { title: "Cakes from £10" }),
        );
      },
    },
  });

  test("runs nothing until its code is kept, then is drawn", async ({ app, relaunch }) => {
    void app;
    const { app: opened, page } = await relaunch();
    const views = await watchHiddenWindows(opened, "webforge-component:");
    const { canvas, left, right } = editor(page);
    const box = canvas.getByText("You haven’t chosen to keep the code in “Price card”");
    await clickOnCanvas(box);
    await expect(right.getByLabel("Title")).toHaveValue("Cakes from £10");
    await expect(left.getByText("Code not kept yet")).toBeVisible();

    await right.getByRole("button", { name: "Keep the Code…" }).click();
    const question = page.getByRole("alertdialog");
    await answerQuestion(question, "Not Now", "The question to keep its code");
    await expect(box).toBeVisible();
    // Opened, shown, selected, listed and asked about: none of it ran the code.
    expect(await views()).toEqual([]);

    await right.getByRole("button", { name: "Keep the Code…" }).click();
    await answerQuestion(question, "Keep the Code", "The question to keep its code");
    await expect(canvas.getByRole("heading", { name: "Cakes from £10" })).toBeVisible(CHECK);
    await expect(right.getByRole("button", { name: "Keep the Code…" })).toHaveCount(0);
    await expect(left.getByText("Code not kept yet")).toHaveCount(0);
    expect((await views()).length).toBeGreaterThan(0);
  });
});
