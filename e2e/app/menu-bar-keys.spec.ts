import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { UNTIL_SAVED } from "./budget.js";
import { clickOnCanvas } from "./canvas-click.js";
import { editor, showUndoHistoryAtStart } from "./editor.js";
import type { WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { answerQuestion } from "./questions.js";
import { expect, test } from "./test.js";

// On macOS the editor's menus are the menu bar's (LF-13), and Edit's Undo and Redo there register
// their keys, so that Cmd+Z in a dialog's text field still undoes its text. Playwright's own key
// presses never reach the menu bar, so site-settings.spec.ts, which presses them there on every
// system, can't show that: here macOS sends them (#3253). The editor handles the same keys itself
// everywhere else: a press must undo or redo one step, never one for the page and one more for the
// menu bar (#414 review).

test.skip(process.platform !== "darwin", "The menus are in the menu bar on macOS only");

// The Undo History panel shown as the app starts, before the canvas is waited for.
test.use({ launch: { afterStart: showUndoHistoryAtStart } });

/** The fixture's window (test.ts), its app launched and closed for each test. */
let page: Page;

test.beforeEach(({ page: window }) => {
  page = window;
});

const canvas = () => editor(page).canvas;
const steps = () => editor(page).undoSteps;

/** Where the history stands: 0 at the newest step, counting back to "Opened page". */
const current = () =>
  steps().evaluateAll((all) =>
    all.findIndex((step) => step.getAttribute("aria-current") === "step"),
  );

/** Waits for the history to stand at `at`, then a moment more: a second fire comes late too. */
async function expectAt(at: number): Promise<void> {
  await expect.poll(current).toBe(at);
  await page.evaluate(() => new Promise((settled) => setTimeout(settled, 300)));
  expect(await current()).toBe(at);
}

/** Puts the focus on the canvas, in its frame, with the heading selected. */
async function focusCanvas(): Promise<void> {
  // Duplicates of it follow it: the first is the one to click.
  const heading = canvas().locator("h1").first();
  const box = await heading.boundingBox();
  if (box === null) throw new Error("Heading not visible");
  await clickOnCanvas(heading, { position: { x: box.width * 0.97, y: box.height - 2 } });
}

/** Puts the focus in the Edit panel, on its search field. */
async function focusEditPanel(): Promise<void> {
  await editor(page).right.getByRole("searchbox", { name: "Search options" }).focus();
}

test("Cmd+Z and Cmd+Shift+Z undo and redo one step, on the canvas and in the Edit panel", async () => {
  await focusCanvas();
  for (let copies = 0; copies < 3; copies += 1) await page.keyboard.press("Meta+d");
  await expect(steps()).toHaveText([
    "Duplicated Heading",
    "Duplicated Heading",
    "Duplicated Heading",
    "Opened page",
  ]);
  await expectAt(0);

  // Each press starts where a second undo or redo would still have a step to take: an undo at
  // the newest two steps, a redo at the third, so a double fire would show (#421 review).
  const press = async (where: () => Promise<void>, keys: string, at: number) => {
    await where();
    await page.keyboard.press(keys);
    await expectAt(at);
  };
  await press(focusCanvas, "Meta+z", 1);
  await press(focusEditPanel, "Meta+z", 2);
  await press(focusEditPanel, "Meta+Shift+z", 1);
  await press(focusCanvas, "Meta+z", 2);
  await press(focusCanvas, "Meta+Shift+z", 1);
  await expect(steps()).toHaveCount(4);
});

/** A Hero added, as a step of the site's own behind whatever is opened next. */
async function addHero(): Promise<void> {
  const { left } = editor(page);
  await left.getByRole("tab", { name: "Add" }).click();
  await left.getByRole("button", { name: "Hero", exact: true }).click();
  await expect(heroes()).toHaveCount(1);
}
const heroes = () => canvas().locator(".site-hero");

/** Settings opened, with " Bakery" typed at the end of the site's name: the dialog and its field. */
async function typeInSettings(app: WebforgeApp) {
  await chooseFromMenu(app, page, "Site", "Site Settings…");
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  const name = dialog.getByRole("textbox", { name: "Site name" });
  await name.click();
  await name.press("End");
  const before = await name.inputValue();
  await name.pressSequentially(" Bakery", { delay: 20 });
  await expect(name).toHaveValue(`${before} Bakery`);
  return { dialog, name, before };
}

/** Waits long enough for a command sent from the menu bar to have run, if it was going to. */
const settle = () => page.evaluate(() => new Promise((settled) => setTimeout(settled, 500)));

/** Presses a key as a person does, through macOS, so the menu bar gets it: "z" with Cmd held. */
async function pressForReal(app: WebforgeApp, key: string, held: string): Promise<void> {
  await app.evaluate(({ app: self, BrowserWindow }) => {
    self.focus({ steal: true });
    BrowserWindow.getAllWindows()[0]?.focus();
  });
  const script = `tell application "System Events" to keystroke "${key}" using ${held}`;
  execFileSync("osascript", ["-e", script], { timeout: 20_000 });
}

test("the menu bar's commands leave the site behind Settings alone (#3253)", async ({ app }) => {
  await addHero();
  const { dialog, name, before } = await typeInSettings(app);

  for (const [menu, item] of [
    ["File", /^Close Site/],
    ["File", /^Publish/],
    ["Edit", /^Duplicate/],
  ] as const) {
    await chooseFromMenu(app, page, menu, item);
    await settle();
  }
  // No question, no other dialog, and Settings as it was.
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(name).toHaveValue(`${before} Bakery`);

  // The same item once Settings has closed: one copy, so the one before never ran, nor waited.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(heroes()).toHaveCount(1);
  await chooseFromMenu(app, page, "Edit", /^Duplicate/);
  await expect(heroes()).toHaveCount(2);
  await settle();
  await expect(heroes()).toHaveCount(2);
});

test("Edit's Undo and Redo are a dialog's text's while it has the focus (#3253)", async ({
  app,
}) => {
  await addHero();
  const undone = await typeInSettings(app);
  await chooseFromMenu(app, page, "Edit", /^Undo/);
  await expect(undone.name).not.toHaveValue(`${undone.before} Bakery`);
  await settle();
  await expect(heroes()).toHaveCount(1);
  await undone.dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(undone.dialog).toHaveCount(0);

  // Redo, with a step of the site's to make again if it went there.
  await chooseFromMenu(app, page, "Edit", /^Undo/);
  await expect(heroes()).toHaveCount(0);
  const { name, before } = await typeInSettings(app);
  await page.evaluate(() => document.execCommand("undo"));
  await expect(name).not.toHaveValue(`${before} Bakery`);
  await chooseFromMenu(app, page, "Edit", /^Redo/);
  await expect(name).toHaveValue(`${before} Bakery`);
  await settle();
  await expect(heroes()).toHaveCount(0);
});

test("a real Cmd+Z in a dialog's text, and in the colour picker's, takes back the typing (#3253)", async ({
  app,
}) => {
  test.skip(process.env.CI === undefined, "macOS asks a person to allow the key presses");
  await addHero();
  const { dialog, name, before } = await typeInSettings(app);
  await pressForReal(app, "z", "command down");
  await expect(name).not.toHaveValue(`${before} Bakery`);
  await settle();
  await expect(heroes()).toHaveCount(1);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);

  await editor(page).right.getByRole("tab", { name: "Theme", exact: true }).click();
  await page.locator('[data-field="color.primary"]').getByRole("button", { name: "Brand" }).click();
  const code = page
    .getByRole("dialog", { name: "Colour picker" })
    .getByRole("textbox", { name: "Hex code" });
  await code.click();
  await code.press("End");
  const full = await code.inputValue();
  await code.press("Backspace");
  await expect(code).not.toHaveValue(full);
  await pressForReal(app, "z", "command down");
  await expect(code).toHaveValue(full);
  await settle();
  await expect(heroes()).toHaveCount(1);
});

/** Edit's first two items, Undo and Redo: their names, and whether they're on or else why not. */
const undoAndRedo = (app: WebforgeApp) =>
  app.evaluate(({ Menu }) =>
    (Menu.getApplicationMenu()?.items.find((each) => each.label === "Edit")?.submenu?.items ?? [])
      .slice(0, 2)
      .map((each) => [each.label, each.enabled, each.sublabel ?? ""]),
  );

test("a real Cmd+Z and Cmd+Shift+Z work in a dialog's text on a site just opened (#3263)", async ({
  app,
}) => {
  test.skip(process.env.CI === undefined, "macOS asks a person to allow the key presses");
  const off = [
    ["Undo", false, "Nothing to undo."],
    ["Redo", false, "Nothing to redo."],
  ];
  await expect.poll(() => undoAndRedo(app)).toEqual(off);
  const { dialog, name, before } = await typeInSettings(app);
  await expect
    .poll(() => undoAndRedo(app))
    .toEqual([
      ["Undo", true, ""],
      ["Redo", true, ""],
    ]);
  await pressForReal(app, "z", "command down");
  await expect(name).not.toHaveValue(`${before} Bakery`);
  await pressForReal(app, "z", "{command down, shift down}");
  await expect(name).toHaveValue(`${before} Bakery`);
  await expect(steps()).toHaveText(["Opened page"]);

  // A button of it focused, then its text again, then closed from there: the site's each time.
  await dialog.getByRole("button", { name: "Cancel" }).focus();
  await expect.poll(() => undoAndRedo(app)).toEqual(off);
  await name.fill(before);
  await expect.poll(async () => (await undoAndRedo(app))[0]).toEqual(["Undo", true, ""]);
  await name.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => undoAndRedo(app)).toEqual(off);

  await addHero();
  await expect.poll(async () => (await undoAndRedo(app))[0]).toEqual(["Undo Added Hero", true, ""]);
});

test("Edit's Undo does nothing behind Settings with a button focused (#3262)", async ({ app }) => {
  await addHero();
  const { dialog, name, before } = await typeInSettings(app);
  await dialog.getByRole("button", { name: "Cancel" }).focus();
  await chooseFromMenu(app, page, "Edit", /^Undo Added Hero/);
  await settle();
  await expect(heroes()).toHaveCount(1);
  await expect(name).toHaveValue(`${before} Bakery`);
});

test("Edit's Undo takes back Theme Studio's change with a theme's card focused (#3253)", async ({
  app,
}) => {
  await chooseFromMenu(app, page, "Site", "Theme Studio…");
  const studio = page.getByRole("dialog", { name: "Theme Studio" });
  const atelier = studio.getByRole("button", { name: /Atelier/ });
  await atelier.click();
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Switch Theme",
    "The question to switch theme",
  );
  await expect(atelier).toHaveAttribute("aria-pressed", "true", UNTIL_SAVED);
  await chooseFromMenu(app, page, "Edit", /^Undo/);
  await expect(atelier).toHaveAttribute("aria-pressed", "false");
});
