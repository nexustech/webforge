import type { Page } from "@playwright/test";
import { EXAMPLE_ATTRIBUTE } from "@webforge/engine/puck-dom";
import { copiedNodeId, SHARED_COPY_TYPE, type SharedSectionId } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { UNTIL_SAVED } from "./budget.js";
import { clickOnCanvas, editRichText, selectSection } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { type Box, below, boxOf, drag } from "./drag.js";
import { editor } from "./editor.js";
import type { WebforgeApp } from "./launch.js";
import { chooseFromMenu, chooseFromSubmenu } from "./menus.js";
import { answerQuestion } from "./questions.js";
import { settled } from "./settled.js";
import { readSite } from "./sites.js";
import { expect, test } from "./test.js";

// Shared sections (1.29, F-ED-23): a section saved once and placed as linked copies; editing any
// copy changes them all in one undo step, and Detach makes one copy a normal section again.

/** The test's window: the fixture's (test.ts), its canvas waited for. */
let page: Page;

// The fixture's window, its app launched and closed for each test.
test.beforeEach(async ({ page: window }) => {
  page = window;
  // Undo History is the left column's second tab, after Add.
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
});

const canvas = () => editor(page).canvas;
const panel = () => editor(page).right;
const steps = () => editor(page).undoSteps;
const banner = () => page.locator(".editor > [role='status']");
const headings = () => canvas().locator(".site-heading");

/** Runs an Edit menu command in `app`, once the menu a previous command closed has gone. */
async function editMenu(app: WebforgeApp, name: string | RegExp): Promise<void> {
  await expect(page.getByRole("menu")).toHaveCount(0);
  await chooseFromMenu(app, page, "Edit", name);
}

/**
 * Runs a command in Edit › Shared Section (#1016) in `app`, once the menu a previous one closed has
 * gone.
 */
async function sharedSectionMenu(app: WebforgeApp, name: string): Promise<void> {
  await expect(page.getByRole("menu")).toHaveCount(0);
  await chooseFromSubmenu(app, page, "Edit", "Shared Section", name);
}

/**
 * Saves the selected section as shared section `name`, from its dialog in `app`, and waits for the
 * dialog to go: it fades out over the canvas, which takes no clicks or drags meanwhile (#1478).
 */
async function saveAsShared(app: WebforgeApp, name: string): Promise<void> {
  await sharedSectionMenu(app, "Save as Shared Section…");
  const dialog = page.getByRole("dialog", { name: "Save as shared section" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(0);
}

/** Selects heading `index` by clicking past the end of its text (clicking the text edits it). */
async function selectHeading(index: number): Promise<void> {
  const heading = headings().nth(index);
  const box = await heading.boundingBox();
  if (box === null) throw new Error("Heading not visible");
  await clickOnCanvas(heading, { position: { x: box.width * 0.97, y: box.height - 2 } });
  await expect(panel().getByRole("heading", { name: "Heading", exact: true })).toBeVisible();
}

test("saves a shared section, edits every copy at once, undoes it, and detaches one", async ({
  app,
}) => {
  await selectSection(page);
  await saveAsShared(app, "Welcome");

  await expect(steps().first()).toHaveText("Saved “Welcome” as a shared section");
  await expect(banner()).toHaveText(
    "Editing shared section “Welcome”: changes apply to 1 copy on 1 page",
  );

  // Duplicating a copy places another linked copy.
  await editMenu(app, "Duplicate");
  await expect(steps().first()).toHaveText("Added a copy of “Welcome”");
  await expect(headings()).toHaveCount(2);
  await expect(banner()).toHaveText(
    "Editing shared section “Welcome”: changes apply to 2 copies on 1 page",
  );

  // An edit in the second copy shows in both, as one step.
  await selectHeading(1);
  await panel().getByLabel("Text", { exact: true }).fill("Opening hours");
  await expect(headings()).toHaveText(["Opening hours", "Opening hours"]);
  await expect(steps().first()).toHaveText("Edited shared section “Welcome”");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(headings()).toHaveText(["Welcome to our business", "Welcome to our business"]);

  // Detached, the second copy is a normal section: its edits stay its own.
  await selectHeading(1);
  await sharedSectionMenu(app, "Detach");
  await expect(steps().first()).toHaveText("Detached “Welcome”");
  await expect(banner()).toHaveCount(0);
  await selectHeading(1);
  await panel().getByLabel("Text", { exact: true }).fill("Only here");
  await expect(headings()).toHaveText(["Welcome to our business", "Only here"]);
  await expect(steps().first()).toHaveText("Edited Heading text");
});

test("draws a shared section's own classes on the canvas, a px side's too, as it changes (#1956)", async ({
  app,
}) => {
  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await selectSection(page);
  await saveAsShared(app, "Welcome");
  // The page holds a copy of it: the section the canvas draws is the shared section's.
  const section = canvas().locator(".site-section").first();
  /** The rules laid over the canvas's CSS until it's compiled with them (#1944): none once it is. */
  const uncompiled = canvas().locator("style[data-webforge-uncompiled-css]");

  // A class nothing else on the site uses, compiled for the canvas. Behind the site's first
  // compiles and Advanced mode's class catalogue, on a busy runner (#1617).
  await panel().getByRole("tab", { name: "Advanced" }).click();
  const classes = panel().getByLabel("CSS classes");
  await classes.fill("tracking-[0.3em]");
  await classes.press("Enter");
  await expect(section).toHaveCSS("letter-spacing", /px$/, UNTIL_SAVED);

  // A px top, shown at once and then compiled; and again once the shared section changes.
  await panel().getByRole("tab", { name: "Style" }).click();
  for (const px of [13, 21]) {
    const field = panel()
      .getByRole("textbox", { name: /^Space inside Top.*Size in px$/ })
      .first();
    await field.fill(String(px));
    await field.press("Enter");
    await expect(section).toHaveCSS("padding-top", `${px}px`);
    await expect(uncompiled).toHaveText("", UNTIL_SAVED);
    await expect(section).toHaveCSS("padding-top", `${px}px`);
  }
  // In Advanced mode, Layers shares the left column with Undo History, and comes first.
  await page.getByRole("tab", { name: "Undo History" }).click();
  await expect(steps().first()).toHaveText("Edited shared section “Welcome”");
});

test("Ctrl/Cmd+V pastes a copied linked copy as the page's own; Ctrl/Cmd+Shift+V places another linked copy (F-ED-23)", async ({
  app,
}) => {
  await selectSection(page);
  await saveAsShared(app, "Welcome");
  await expect(banner()).toHaveText(
    "Editing shared section “Welcome”: changes apply to 1 copy on 1 page",
  );
  await settled(canvas().locator(".site-section").first(), "the section", { at: false });
  await selectSection(page);
  await page.keyboard.press("ControlOrMeta+c");

  await page.keyboard.press("ControlOrMeta+v");
  await expect(steps().first()).toHaveText("Pasted Section");
  await expect(headings()).toHaveCount(2);
  // The pasted section is the page's own: no banner for it.
  await expect(banner()).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+Shift+v");
  await expect(steps().first()).toHaveText("Added a copy of “Welcome”");
  await expect(headings()).toHaveCount(3);
  await expect(banner()).toHaveText(
    "Editing shared section “Welcome”: changes apply to 2 copies on 1 page",
  );

  // An element isn't a shared section: nothing is pasted, and the reason is shown.
  await selectHeading(1);
  await page.keyboard.press("ControlOrMeta+c");
  await page.keyboard.press("ControlOrMeta+Shift+v");
  await expect(
    page.getByText("Only a shared section can be pasted as a linked copy: use Paste for this one."),
  ).toBeVisible();
  await expect(headings()).toHaveCount(3);
});

test("renames a shared section, then deletes it after asking, its copies staying", async ({
  app,
}) => {
  await selectSection(page);
  await saveAsShared(app, "Welcome");
  await editMenu(app, "Duplicate");
  await expect(headings()).toHaveCount(2);

  await sharedSectionMenu(app, "Rename…");
  const rename = page.getByRole("dialog", { name: "Rename shared section" });
  const name = rename.getByRole("textbox", { name: "Name" });
  // Its own name, in other capitals, is allowed (another section's isn't: unit tests).
  await name.fill("WELCOME ");
  await expect(rename.getByRole("button", { name: "Rename" })).toBeEnabled();
  await name.fill("Opening hours");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(rename).toHaveCount(0);
  await expect(steps().first()).toHaveText("Renamed “Welcome” to “Opening hours”");
  await expect(banner()).toHaveText(
    "Editing shared section “Opening hours”: changes apply to 2 copies on 1 page",
  );

  // Deleting asks first (D7); its copies stay as normal sections.
  await sharedSectionMenu(app, "Delete");
  const ask = page.getByRole("alertdialog", { name: "Delete shared section “Opening hours”?" });
  await expect(ask).toContainText("1 page of your site will change.");
  await answerQuestion(ask, "Delete Shared Section", "The question to delete the shared section");
  await expect(steps().first()).toHaveText("Deleted shared section “Opening hours”", UNTIL_SAVED);
  await expect(banner()).toHaveCount(0);
  await expect(headings()).toHaveText(["Welcome to our business", "Welcome to our business"]);

  // Now normal sections: an edit in one stays in it.
  await selectHeading(1);
  await panel().getByLabel("Text", { exact: true }).fill("Only here");
  await expect(headings()).toHaveText(["Welcome to our business", "Only here"]);
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(banner()).toHaveText(
    "Editing shared section “Opening hours”: changes apply to 2 copies on 1 page",
  );
});

test("renames and deletes a shared section on no page from the Add panel, and undoes the delete", async ({
  app,
}) => {
  await selectSection(page);
  await saveAsShared(app, "Welcome");
  // Its only copy deleted: the shared section is on no page, so only the Add panel reaches it.
  await editMenu(app, /^Delete(?! shared)/);
  await expect(headings()).toHaveCount(0);

  const left = editor(page).left;
  await left.getByRole("tab", { name: "Add" }).click();
  const shared = left.getByRole("list", { name: "Shared sections" });
  await shared.getByRole("button", { name: "Actions for “Welcome”" }).click();
  // Exact: the Edit menu, just closed, may still list its own "Rename… F2" on a slow machine.
  await page.getByRole("menuitem", { name: "Rename…", exact: true }).click();
  const rename = page.getByRole("dialog", { name: "Rename shared section" });
  await expect(rename.getByRole("textbox", { name: "Name" })).toBeFocused();
  await rename.getByRole("textbox", { name: "Name" }).fill("Opening hours");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(shared.getByRole("button", { name: "Opening hours", exact: true })).toBeVisible();

  // No page has a copy: nothing to ask (D7), and it goes in one step.
  await shared.getByRole("button", { name: "Actions for “Opening hours”" }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(shared).toHaveCount(0);

  await editMenu(app, "Undo");
  await expect(shared.getByRole("button", { name: "Opening hours", exact: true })).toBeVisible();
  await left.getByRole("tab", { name: "Undo History" }).click();
  await expect(steps()).toContainText([
    "Deleted shared section “Opening hours”",
    "Renamed “Welcome” to “Opening hours”",
  ]);
});

/**
 * How far down a selected section to press in its left padding to drag it: above the padding grip
 * at the middle of its side, which a Wide section (3.21) has at the canvas's edge, where 1% of its
 * width falls.
 */
const GRAB_HEIGHT = 0.25;

/** A point in a section's left padding, near its bottom: on the section, not on what it holds. */
const padding = (box: Box, fromBottom = 6) => ({
  x: box.x + 6,
  y: box.y + box.height - fromBottom,
});

test("Ctrl/Cmd+Shift-drag of a copy places another linked copy; Ctrl/Cmd-drag a section of the page's own (1.30)", async ({
  app,
}) => {
  await selectSection(page);
  await saveAsShared(app, "Welcome");
  await expect(steps().first()).toHaveText("Saved “Welcome” as a shared section");
  const sections = canvas().locator(".site-section");
  const first = sections.first();
  // The section is shown again as a linked copy: grabbed only once it is drawn and still.
  await expect(banner()).toHaveText(
    "Editing shared section “Welcome”: changes apply to 1 copy on 1 page",
  );
  await settled(first, "the section", { at: false });

  // Dragged with Ctrl/Cmd+Shift onto its own lower edge: another linked copy, after it.
  await page.keyboard.down("ControlOrMeta");
  await page.keyboard.down("Shift");
  await drag(page, first, padding(await boxOf(first, "Section")), 0.01, GRAB_HEIGHT);
  await page.keyboard.up("Shift");
  await page.keyboard.up("ControlOrMeta");
  await expect(steps().first()).toHaveText("Added a copy of “Welcome”");
  await expect(headings()).toHaveCount(2);
  await expect(banner()).toHaveText(
    "Editing shared section “Welcome”: changes apply to 2 copies on 1 page",
  );

  // An element inside a copy can't be a linked copy: with Shift, its drag changes nothing.
  await page.keyboard.down("ControlOrMeta");
  await page.keyboard.down("Shift");
  await drag(
    page,
    headings().first(),
    await below(canvas().locator(".site-text").first(), -3),
    0.97,
  );
  await page.keyboard.up("Shift");
  await page.keyboard.up("ControlOrMeta");
  await expect(headings()).toHaveCount(2);
  await expect(steps().first()).toHaveText("Added a copy of “Welcome”");

  // With Ctrl/Cmd alone: a section of the page's own, linked to nothing.
  const last = sections.last();
  await page.keyboard.down("ControlOrMeta");
  await drag(page, first, padding(await boxOf(last, "Section")), 0.01, GRAB_HEIGHT);
  await page.keyboard.up("ControlOrMeta");
  await expect(steps().first()).toHaveText("Duplicated Section");
  await expect(headings()).toHaveCount(3);
  await expect(banner()).toHaveCount(0);
});

test.describe("An example in a shared section", () => {
  const HOURS = "shared-hours" as SharedSectionId;
  const COPIES = ["first", "second"] as const;
  test.use({
    siteFile: {
      name: "Hours",
      build: (site) => {
        const text = { text: "<p>Open from 9am</p>", examples: { text: true } as const };
        const section = testNode("Section", "around", {
          content: [testNode("Text", "said", text)],
        });
        site.sharedSections = { [HOURS]: { id: HOURS, name: "Hours", section } };
        const home = site.pages[site.homePageId];
        if (home === undefined) throw new Error("no home page");
        // A suffix each, as two copies of one section may share none.
        home.doc.content = COPIES.map((id, at) => ({
          type: SHARED_COPY_TYPE,
          props: { id, sharedSectionId: HOURS, anchorSuffix: String(at + 1) },
        }));
      },
    },
  });

  test("loses its mark in every copy once it's typed over in one (#3120)", async () => {
    const outlined = canvas().locator(`[${EXAMPLE_ATTRIBUTE}]`);
    await expect(outlined).toHaveCount(2);

    const text = editor(page).richText(copiedNodeId("second", "said"));
    await editRichText(text);
    await placeCaret(text, "end");
    await page.keyboard.type(" to 5pm");
    await expect(outlined).toHaveCount(0);
    await expect
      .poll(async () => JSON.stringify((await readSite(page))?.sharedSections[HOURS]?.section))
      .toContain("Open from 9am to 5pm");
    const section = (await readSite(page))?.sharedSections[HOURS]?.section;
    expect(JSON.stringify(section)).not.toContain("examples");

    await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
    await expect(outlined).toHaveCount(2);
  });
});
