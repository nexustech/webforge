import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { ProjectStore } from "@webforge/storage";
import { UNTIL_SAVED } from "./budget.js";
import { editor } from "./editor.js";
import { launchSecondInstance, userDataOf, type WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { answerUnsaved, failSaves, saveStatus } from "./save-status.js";
import { sessionEnder } from "./session-end.js";
import {
  askToSaveVersion,
  closeSite,
  exportFromEditor,
  type RendererWindow,
  stubFileDialogs,
} from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// The latest changes can't be saved (#3018): before the window closes, or its site closes or gives
// way to another, the system's box asks "Your latest changes aren't saved. Close anyway?". A copy
// or a version made from the file stops and says why; an export, made from the editor, has them.

let bakery: string;

/** The fixture (test.ts), each test's app opening Bakery, a blank site in the test's folder. */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    bakery = join(folder, "Bakery.wforge");
    writeSite(bakery, { name: "Bakery", build: () => undefined });
    await use({ ...launch, args: [...(launch.args ?? []), bakery] });
  },
});

/** What the person changed, which can't be saved: a Hero more than the starter site has. */
const ADDED = '"type":"Hero"';

/** How many of {@link ADDED} the site's file holds, read straight from the disk. */
function addedInFile(): number {
  const store = ProjectStore.open(bakery, { readOnly: true });
  try {
    return JSON.stringify(store.readSite()).split(ADDED).length - 1;
  } finally {
    store.close();
  }
}

/**
 * Adds a Hero with every save refused, the question answered with `button`: `asked` gives what was
 * asked, `savesAgain` lets saves through, and `before` is how many Heroes the file holds.
 */
async function changeUnsaved(
  app: WebforgeApp,
  page: Page,
  button: "Keep Working" | "Close Without Saving",
) {
  await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
  const before = addedInFile();
  const savesAgain = await failSaves(app);
  const { asked } = await answerUnsaved(app, button);
  await editor(page).addFromPanel("Sections", "Hero");
  await expect(saveStatus(page)).toHaveAttribute("data-status", "error", UNTIL_SAVED);
  return { asked, savesAgain, before };
}

/** The open site's file name, or none on the start screen. */
const currentFile = (page: Page) =>
  page.evaluate(
    async () =>
      (await (window as unknown as RendererWindow).webforge.project.getCurrent())?.fileName,
  );

const closeWindow = (app: WebforgeApp) =>
  app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });

/** The window is still the editor on Bakery, its change still there and still unsaved. */
async function expectKept(page: Page): Promise<void> {
  expect(await currentFile(page)).toBe("Bakery.wforge");
  await expect(saveStatus(page)).toHaveAttribute("data-status", "error");
}

test("closing the window asks: Keep Working keeps it, and the next close saves and closes", async ({
  app,
  page,
}) => {
  const { asked, savesAgain, before } = await changeUnsaved(app, page, "Keep Working");

  await closeWindow(app);
  await expect.poll(async () => (await asked()).length).toBe(1);
  expect((await asked())[0]).toEqual({
    message: "Your latest changes aren't saved. Close anyway?",
    detail:
      "“Bakery” is about to close, and what isn't saved will be lost. To see why it isn't saved, keep working and look at Not saved in the title bar.",
    buttons: ["Keep Working", "Close Without Saving"],
  });
  await expectKept(page);

  // Asked again, as nothing is saved yet; then saves work, and it closes with everything in it.
  await closeWindow(app);
  await expect.poll(async () => (await asked()).length).toBe(2);
  await expectKept(page);
  await savesAgain();
  const closed = app.untilClosed();
  await closeWindow(app);
  await closed;
  expect(addedInFile()).toBe(before + 1);
});

test("Close Without Saving closes the window without them", async ({ app, page }) => {
  const { before } = await changeUnsaved(app, page, "Close Without Saving");
  const closed = app.untilClosed();
  await closeWindow(app);
  await closed;
  expect(addedInFile()).toBe(before);
});

test("quitting asks: Keep Working calls it off, and a double-clicked site opens after", async ({
  app,
  page,
  folder,
}) => {
  const { asked, savesAgain, before } = await changeUnsaved(app, page, "Keep Working");
  await app.evaluate(({ app }) => app.quit());
  await expect.poll(async () => (await asked()).length).toBe(1);
  await expectKept(page);

  // Were it still quitting, a site handed over would open without the window showing it.
  await savesAgain();
  const florist = join(folder, "Florist.wforge");
  ProjectStore.create(florist, { name: "Florist" }).close();
  const reloaded = page.waitForEvent("load");
  await launchSecondInstance({ args: [florist], userDataDir: await userDataOf(app) });
  await reloaded;
  expect(await currentFile(page)).toBe("Florist.wforge");
  expect(addedInFile()).toBe(before + 1);
});

test("File › Close Site asks: Keep Working keeps the site, Close Without Saving closes it", async ({
  app,
  page,
}) => {
  const { asked, before } = await changeUnsaved(app, page, "Keep Working");
  await chooseFromMenu(app, page, "File", "Close Site");
  await expect.poll(async () => (await asked()).length).toBe(1);
  await expectKept(page);

  // On again, and nothing more said.
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  await answerUnsaved(app, "Close Without Saving");
  await closeSite(app, page);
  expect(addedInFile()).toBe(before);
});

test("a double-clicked site asks: Keep Working keeps the open one, Close Without Saving opens the other", async ({
  app,
  page,
  folder,
}) => {
  const { asked, before } = await changeUnsaved(app, page, "Keep Working");
  const florist = join(folder, "Florist.wforge");
  ProjectStore.create(florist, { name: "Florist" }).close();
  const userDataDir = await userDataOf(app);

  await launchSecondInstance({ args: [florist], userDataDir });
  await expect.poll(async () => (await asked()).length).toBe(1);
  await expectKept(page);

  await answerUnsaved(app, "Close Without Saving");
  const reloaded = page.waitForEvent("load");
  await launchSecondInstance({ args: [florist], userDataDir });
  await reloaded;
  expect(await currentFile(page)).toBe("Florist.wforge");
  expect(addedInFile()).toBe(before);
});

test("a version and a ZIP stop and say why; an export has the changes", async ({
  app,
  page,
  folder,
}) => {
  await changeUnsaved(app, page, "Close Without Saving");
  const toasts = page.locator("[data-sonner-toast]");

  // Said in its dialog, which keeps the name typed (#3162).
  const naming = await askToSaveVersion(page, "Mine");
  await expect(naming.getByRole("alert")).toContainText("so a version would miss them");
  await expect(naming.getByLabel("Version name")).toHaveValue("Mine");
  await naming.getByRole("button", { name: "Cancel" }).click();
  await expect(naming).toHaveCount(0);

  await chooseFromMenu(app, page, "File", "Save a Copy as ZIP…");
  await expect(toasts.filter({ hasText: "so the copy would miss them" })).toBeVisible();

  const out = join(folder, "website");
  await stubFileDialogs(app, out);
  const sections = await editor(page).canvas.locator("section").count();
  await exportFromEditor(page);
  const html = readFileSync(join(out, "index.html"), "utf8");
  expect(html.split("<section").length - 1, "the exported page's sections").toBe(sections);
});

test.describe(() => {
  test.skip(process.platform !== "win32", "Windows' end of a session; macOS and Linux quit");

  test("Windows shutting down is held back and asked about, each time it asks", async ({
    app,
    page,
  }) => {
    const { asked, before } = await changeUnsaved(app, page, "Keep Working");
    for (const time of [1, 2]) {
      const ender = await sessionEnder(app);
      try {
        expect(await ender.send(), "the query's answer: 0, the end held back").toBe(0);
      } finally {
        ender.dispose();
      }
      await expect.poll(async () => (await asked()).length).toBe(time);
      await expectKept(page);
    }

    await answerUnsaved(app, "Close Without Saving");
    const ender = await sessionEnder(app);
    const closed = app.untilClosed();
    try {
      await ender.send();
    } finally {
      ender.dispose();
    }
    await closed;
    expect(addedInFile()).toBe(before);
  });
});
