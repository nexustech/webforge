import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { ProjectStore } from "@webforge/storage";
import { UNTIL_SAVED } from "./budget.js";
import { editor } from "./editor.js";
import { launchSecondInstance, userDataOf, type WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { answerUnsaved, failSaves, pressSave, saveStatus } from "./save-status.js";
import { sessionEnder } from "./session-end.js";
import {
  askToClose,
  askToSaveVersion,
  closeSite,
  currentFile,
  exportFromEditor,
  stubFileDialogs,
} from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// The latest changes can't be saved (#3018): before the window closes, or its site closes or gives
// way to another, the system's box asks "Your latest changes aren't saved. Close anyway?". A copy
// or a version made from the file stops and says why; an export, made from the editor, has them.
// It asks about an open dialog's changes too (#3244), and a field still being typed in is set first
// (#3261), at the end.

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

/** The site in Bakery's file, read straight from the disk, as text. */
function fileText(): string {
  const store = ProjectStore.open(bakery, { readOnly: true });
  try {
    return JSON.stringify(store.readSite());
  } finally {
    store.close();
  }
}

/** How many of {@link ADDED} the site's file holds. */
const addedInFile = (): number => fileText().split(ADDED).length - 1;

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

  await askToClose(app);
  await expect.poll(async () => (await asked()).length).toBe(1);
  expect((await asked())[0]).toEqual({
    message: "Your latest changes aren't saved. Close anyway?",
    detail:
      "“Bakery” is about to close, and what isn't saved will be lost. To see why it isn't saved, keep working and look at Not saved in the title bar.",
    buttons: ["Keep Working", "Close Without Saving"],
  });
  await expectKept(page);

  // Asked again, as nothing is saved yet; then saves work, and it closes with everything in it.
  await askToClose(app);
  await expect.poll(async () => (await asked()).length).toBe(2);
  await expectKept(page);
  await savesAgain();
  const closed = app.untilClosed();
  await askToClose(app);
  await closed;
  expect(addedInFile()).toBe(before + 1);
});

test("Close Without Saving closes the window without them", async ({ app, page }) => {
  const { before } = await changeUnsaved(app, page, "Close Without Saving");
  const closed = app.untilClosed();
  await askToClose(app);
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

/** What a dialog's or a field's test types: nothing else in the site has it. */
const TYPED = "zzz-typed";

/** What the box says of an open dialog's changes, with Bakery open. */
const DIALOG_ASKED = {
  message: "An open dialog has changes that aren't saved. Close anyway?",
  detail:
    "“Bakery” is about to close, and you'll lose them. To keep them, go back and finish in the dialog first.",
  buttons: ["Keep Editing", "Close Without Saving"],
};

/** A site of its own in `folder`, to double-click: its file. */
function florist(folder: string): string {
  const path = join(folder, "Florist.wforge");
  ProjectStore.create(path, { name: "Florist" }).close();
  return path;
}

/** Site Settings, its site's name typed in and not saved: the field. */
async function typeInSettings(app: WebforgeApp, page: Page) {
  await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
  await chooseFromMenu(app, page, "Site", "Site Settings…");
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  const field = dialog.getByRole("textbox", { name: "Site name" });
  await field.fill(TYPED);
  return { dialog, field };
}

/** Closes the window and waits for Webforge to say that it has: one that asks never does. */
async function closesUnasked(app: WebforgeApp): Promise<void> {
  await answerUnsaved(app, "Keep Editing");
  await askToClose(app);
  await app.saidClosed;
}

test.describe("an open dialog's changes (#3244)", () => {
  test("closing the window asks: Keep Editing leaves the text there, Close Without Saving closes", async ({
    app,
    page,
  }) => {
    const { field } = await typeInSettings(app, page);
    const { asked } = await answerUnsaved(app, "Keep Editing");
    await askToClose(app);
    await expect.poll(asked).toEqual([DIALOG_ASKED]);
    await expect(field).toHaveValue(TYPED);

    await answerUnsaved(app, "Close Without Saving");
    const closed = app.untilClosed();
    await askToClose(app);
    await closed;
    expect(fileText()).not.toContain(TYPED);
  });

  test("saved in the dialog, it closes unasked, with them in the file", async ({ app, page }) => {
    const { dialog } = await typeInSettings(app, page);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await closesUnasked(app);
    expect(fileText()).toContain(TYPED);
  });

  test("a dialog with nothing changed closes unasked; Page Settings with something asks", async ({
    app,
    page,
  }) => {
    await editor(page).right.getByRole("tab", { name: "Site" }).click();
    await page.getByRole("button", { name: "Actions for “Home”" }).click();
    await page.getByRole("menuitem", { name: "Page Settings…" }).click();
    const dialog = page.getByRole("dialog", { name: "Settings for “Home”" });
    const name = dialog.getByRole("textbox", { name: "Page name" });
    const before = await name.inputValue();
    await name.fill(TYPED);
    const { asked } = await answerUnsaved(app, "Keep Editing");
    await askToClose(app);
    await expect.poll(asked).toEqual([DIALOG_ASKED]);
    await expect(name).toHaveValue(TYPED);

    await name.fill(before);
    await closesUnasked(app);
  });

  test("with a site that can't be saved, one box asks about both", async ({ app, page }) => {
    await changeUnsaved(app, page, "Keep Working");
    await chooseFromMenu(app, page, "Site", "Site Settings…");
    const field = page
      .getByRole("dialog", { name: "Settings", exact: true })
      .getByRole("textbox", { name: "Site name" });
    await field.fill(TYPED);
    const { asked } = await answerUnsaved(app, "Keep Working");
    await askToClose(app);
    await expect
      .poll(async () => (await asked()).map(({ message }) => message))
      .toEqual([
        "Your latest changes aren't saved, and an open dialog has changes too. Close anyway?",
      ]);
    await expect(field).toHaveValue(TYPED);
    await answerUnsaved(app, "Close Without Saving");
  });

  test("quitting and a double-clicked site ask, and Keep Editing calls off each", async ({
    app,
    page,
    folder,
  }) => {
    const { field } = await typeInSettings(app, page);
    const { asked } = await answerUnsaved(app, "Keep Editing");
    await app.evaluate(({ app }) => app.quit());
    await expect.poll(asked).toEqual([DIALOG_ASKED]);

    const other = { args: [florist(folder)], userDataDir: await userDataOf(app) };
    await launchSecondInstance(other);
    await expect.poll(asked).toEqual([DIALOG_ASKED, DIALOG_ASKED]);
    expect(await currentFile(page)).toBe("Bakery.wforge");
    await expect(field).toHaveValue(TYPED);

    await answerUnsaved(app, "Close Without Saving");
    const reloaded = page.waitForEvent("load");
    await launchSecondInstance(other);
    await reloaded;
    expect(await currentFile(page)).toBe("Florist.wforge");
  });

  test("New Site isn't asked about its own answers as it makes the site", async ({
    app,
    page,
    folder,
  }) => {
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
    await stubFileDialogs(app, join(folder, "Cafe.wforge"));
    await chooseFromMenu(app, page, "File", "New Site…");
    const dialog = page.getByRole("dialog", { name: "New Site" });
    await dialog.getByRole("textbox", { name: "Site name" }).fill("Cafe");
    const { asked } = await answerUnsaved(app, "Keep Editing");
    const reloaded = page.waitForEvent("load");
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await reloaded;
    expect(await currentFile(page)).toBe("Cafe.wforge");
    expect(await asked()).toEqual([]);
  });

  test("Style This… closes unasked: its changes are in the site", async ({ app, page }) => {
    const { right, canvas, addFromPanel } = editor(page);
    await addFromPanel("Sections", "Hero");
    await expect(canvas.locator(".site-hero h1")).toBeVisible();
    await right.getByRole("tab", { name: "Style" }).click();
    await right.getByRole("button", { name: "Style This Hero…" }).click();
    const dialog = page.getByRole("dialog", { name: "Style this Hero" });
    await dialog.getByRole("switch", { name: "Underline" }).click();
    await expect(canvas.locator(".site-hero h1")).toHaveClass(/(^| )underline!( |$)/);
    await closesUnasked(app);
    expect(fileText()).toContain('"lookUnderline":true');
  });

  test("Windows shutting down is held back and asked about", async ({ app, page }) => {
    test.skip(process.platform !== "win32", "Windows' end of a session; macOS and Linux quit");
    const { field } = await typeInSettings(app, page);
    const { asked } = await answerUnsaved(app, "Keep Editing");
    const ender = await sessionEnder(app);
    try {
      expect(await ender.send(), "the query's answer: 0, the end held back").toBe(0);
    } finally {
      ender.dispose();
    }
    await expect.poll(asked).toEqual([DIALOG_ASKED]);
    await expect(field).toHaveValue(TYPED);
  });

  test("macOS's menu bar closes nothing behind the dialog", async ({ app, page }) => {
    test.skip(process.platform !== "darwin", "the menu bar");
    const { field } = await typeInSettings(app, page);
    const { asked } = await answerUnsaved(app, "Close Without Saving");
    await chooseFromMenu(app, page, "File", "Close Site");
    // Main has had its turn by the time it answers this.
    expect(await currentFile(page)).toBe("Bakery.wforge");
    await expect(field).toHaveValue(TYPED);
    expect(await asked()).toEqual([]);
  });

  test.describe("on the start screen", () => {
    test.use({ launch: { site: false } });

    test("New Site part-way through is asked about, closing and as a site is double-clicked", async ({
      app,
      page,
      folder,
    }) => {
      await page.getByRole("button", { name: "Choose a Template Yourself…", exact: true }).click();
      const name = page
        .getByRole("dialog", { name: "New Site" })
        .getByRole("textbox", { name: "Site name" });
      await name.fill(TYPED);
      const { asked } = await answerUnsaved(app, "Keep Editing");
      await askToClose(app);
      const start = {
        ...DIALOG_ASKED,
        detail:
          "If you close now, you'll lose them. To keep them, go back and finish in the dialog first.",
      };
      await expect.poll(asked).toEqual([start]);

      const other = { args: [florist(folder)], userDataDir: await userDataOf(app) };
      await launchSecondInstance(other);
      await expect.poll(asked).toEqual([start, start]);
      await expect(name).toHaveValue(TYPED);

      await answerUnsaved(app, "Close Without Saving");
      const reloaded = page.waitForEvent("load");
      await launchSecondInstance(other);
      await reloaded;
      expect(await currentFile(page)).toBe("Florist.wforge");
    });
  });
});

/** Starts naming the Hero in Layers: its box, with {@link TYPED} in it. */
async function nameHero(page: Page) {
  const { addFromPanel, canvas } = editor(page);
  await addFromPanel("Sections", "Hero");
  await expect(canvas.locator(".site-hero h1")).toBeVisible();
  await expect.poll(addedInFile, UNTIL_SAVED).toBe(1);
  await page.getByRole("treeitem", { name: /Hero/ }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const box = page.getByRole("textbox", { name: /^Name for this/ });
  await box.fill(TYPED);
  return box;
}

/** The selected Hero's Anchor ID, in Advanced mode, with `text` typed in it. */
async function typeAnchor(app: WebforgeApp, page: Page, text: string) {
  const { right } = editor(page);
  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await right.getByRole("tab", { name: "Advanced" }).click();
  const anchor = right.getByLabel("Anchor ID");
  await anchor.fill(text);
  return anchor;
}

test.describe("a field still being typed in (#3261)", () => {
  test("a layer's name is kept by Ctrl+S, its box open still, and by closing", async ({
    app,
    page,
  }) => {
    const box = await nameHero(page);
    await pressSave(app);
    await expect.poll(fileText, UNTIL_SAVED).toContain(TYPED);
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(TYPED);

    await box.fill(`${TYPED} again`);
    await closesUnasked(app);
    expect(fileText()).toContain(`${TYPED} again`);
  });

  test("a layer's name is kept as another site is opened", async ({ app, page, folder }) => {
    await nameHero(page);
    const reloaded = page.waitForEvent("load");
    await launchSecondInstance({
      args: [florist(folder)],
      userDataDir: await userDataOf(app),
    });
    await reloaded;
    expect(await currentFile(page)).toBe("Florist.wforge");
    expect(fileText()).toContain(TYPED);
  });

  test("an Anchor ID is kept; one that isn't allowed isn't, and nothing is asked", async ({
    app,
    page,
  }) => {
    await editor(page).addFromPanel("Sections", "Hero");
    await expect.poll(addedInFile, UNTIL_SAVED).toBe(1);
    const anchor = await typeAnchor(app, page, TYPED);
    await pressSave(app);
    await expect.poll(fileText, UNTIL_SAVED).toContain(TYPED);

    await anchor.fill("Not Allowed");
    await closesUnasked(app);
    expect(fileText()).toContain(TYPED);
    expect(fileText()).not.toContain("Not Allowed");
  });

  test("an Anchor ID stays in its field on Keep Working, and is saved once it can be", async ({
    app,
    page,
  }) => {
    const { asked, savesAgain } = await changeUnsaved(app, page, "Keep Working");
    const anchor = await typeAnchor(app, page, TYPED);
    await askToClose(app);
    await expect.poll(async () => (await asked()).length).toBe(1);
    await expect(anchor).toHaveValue(TYPED);
    await savesAgain();
    await closesUnasked(app);
    expect(fileText()).toContain(TYPED);
  });

  test("a colour's name and a colour in the open picker are kept, in Theme Studio", async ({
    app,
    page,
  }) => {
    await chooseFromMenu(app, page, "Site", "Theme Studio…");
    const studio = page.getByRole("dialog", { name: "Theme Studio" });
    await studio.getByRole("tab", { name: "Colours" }).click();
    await studio.getByRole("button", { name: "Add a Colour" }).click();
    await studio.getByRole("textbox", { name: /: its name$/ }).fill(TYPED);
    await pressSave(app);
    await expect.poll(fileText, UNTIL_SAVED).toContain(TYPED);

    const before = fileText();
    await studio.getByRole("button", { name: "Brand Page", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "Colour picker" });
    await picker.getByRole("textbox", { name: "Hex code" }).fill("#123456");
    await closesUnasked(app);
    expect(fileText()).not.toBe(before);
  });
});
