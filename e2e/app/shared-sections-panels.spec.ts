import type { Page } from "@playwright/test";
import { OVERLAY, SELECTED_OUTLINE } from "@webforge/engine/puck-dom";
import { UNTIL_SAVED } from "./budget.js";
import { selectSection } from "./canvas-click.js";
import { editor } from "./editor.js";
import type { WebforgeApp } from "./launch.js";
import { chooseFromMenu, chooseFromSubmenu } from "./menus.js";
import { CANVAS_FRAME } from "./selectors.js";
import { expect, test } from "./test.js";

// Shared sections in the panels (1.29, F-ED-23): the Add panel places linked copies, Layers marks
// them, and deleting inside a copy asks first, as it changes every copy (D7).

/** The test's window: the fixture's (test.ts), its canvas waited for. */
let page: Page;

// The fixture's window, its app launched and closed for each test.
test.beforeEach(async ({ page: window }) => {
  page = window;
  // Undo History is the left column's second tab, after Add.
  await left().getByRole("tab", { name: "Undo History" }).click();
});

const canvas = () => editor(page).canvas;
const left = () => editor(page).left;
const panel = () => editor(page).right;
const steps = () => editor(page).undoSteps;
const headings = () => canvas().locator(".site-heading");
const confirmation = () => page.getByRole("alertdialog");

/** The Edit menu's Delete, not Edit › Shared Section › Delete…. */
const DELETE = /^Delete(?! shared)/;

/** Runs an Edit menu command in `app`. */
async function editMenu(app: WebforgeApp, name: string | RegExp): Promise<void> {
  await chooseFromMenu(app, page, "Edit", name);
}

/** Runs a command in Edit › Shared Section (#1016) in `app`. */
async function sharedSectionMenu(app: WebforgeApp, name: string): Promise<void> {
  await chooseFromSubmenu(app, page, "Edit", "Shared Section", name);
}

/**
 * Deletes heading `index` through the Edit menu: a click on its text selects it (and edits it, so
 * the Delete key would go to the text).
 */
async function deleteHeading(app: WebforgeApp, index: number): Promise<void> {
  await headings().nth(index).click();
  await expect(panel().getByRole("heading", { name: "Heading", exact: true })).toBeVisible();
  await editMenu(app, DELETE);
}

test("places a copy from the Add panel, asks before deleting inside one, marks copies in Layers, and deletes whole copies without asking", async ({
  app,
}) => {
  await selectSection(page);
  await sharedSectionMenu(app, "Save as Shared Section…");
  const dialog = page.getByRole("dialog", { name: "Save as shared section" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Welcome");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(steps().first()).toHaveText("Saved “Welcome” as a shared section");

  // The Add panel lists it first; a click places another linked copy after the selected one.
  await left().getByRole("tab", { name: "Add" }).click();
  await left()
    .getByRole("list", { name: "Shared sections" })
    .getByRole("button", { name: "Welcome", exact: true })
    .click();
  await expect(headings()).toHaveCount(2);
  await left().getByRole("tab", { name: "Undo History" }).click();
  await expect(steps().first()).toHaveText("Added a copy of “Welcome”");

  // Deleting a Heading inside a copy deletes it from every copy: asked first.
  await deleteHeading(app, 1);
  await expect(confirmation()).toHaveAccessibleName(
    "Delete Heading from the Shared Section “Welcome”?",
  );
  await expect(confirmation()).toContainText(
    "All 2 copies of the section show the change. 1 page of your site will change.",
  );
  await confirmation().getByRole("button", { name: "Cancel" }).click();
  // Gone, not fading out: until then the canvas takes no clicks.
  await expect(confirmation()).toHaveCount(0);
  await expect(headings()).toHaveCount(2);

  await deleteHeading(app, 1);
  await confirmation().getByRole("button", { name: "Delete" }).click();
  // The canvas drew them gone as Delete was chosen; the step is recorded once Version History's
  // version is saved (4.6), which can be after the question has faded out.
  await expect(headings()).toHaveCount(0);
  await expect(confirmation()).toHaveCount(0);

  // Undo on the canvas, where macOS' menu bar leaves the focus, on every OS, without waiting for
  // the step: pressed before it's recorded, Undo waits for it rather than being lost (#1344).
  await page
    .locator(CANVAS_FRAME)
    .evaluate((frame: HTMLIFrameElement) => frame.contentWindow?.focus());
  await page.keyboard.press("ControlOrMeta+z");
  await expect(headings()).toHaveCount(2, UNTIL_SAVED);

  // Layers marks both copies.
  const copies = () =>
    left()
      .getByRole("tree", { name: "Layers" })
      .getByRole("treeitem", { name: /^Linked copy of “Welcome”/ });
  await expect(copies()).toHaveCount(2);

  // A whole copy goes from this page only, without the question: from Layers' Delete (the same
  // command as the Delete key and the Edit menu), then from the canvas's quick bar.
  await copies().first().click();
  await left()
    .getByRole("toolbar", { name: "Layer actions" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(copies()).toHaveCount(1);
  await copies().first().click();
  await canvas()
    .locator(OVERLAY)
    .filter({ has: canvas().locator(SELECTED_OUTLINE) })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(copies()).toHaveCount(0);
  await expect(confirmation()).toHaveCount(0);
  await expect(headings()).toHaveCount(0);
});
