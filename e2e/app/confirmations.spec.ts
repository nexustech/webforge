import type { Page } from "@playwright/test";
import { OVERLAY, SELECTED_OUTLINE } from "@webforge/engine/puck-dom";
import type { PageId } from "@webforge/model";
import { UNTIL_SAVED } from "./budget.js";
import { clickOnCanvas } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { editor } from "./editor.js";
import { expectGone } from "./gone.js";
import { CANVAS_AREA } from "./selectors.js";
import { expect, test } from "./test.js";

// Site-wide confirmations (1.26, D7, F-ED-14): deleting a page, or an element of the shared Footer,
// says how many pages it changes first, and stays one undo step. Nothing else changes the site
// while the question is open.

/** The test's window: the fixture's (test.ts), its canvas waited for. */
let page: Page;

// Bakery, which the fixture's app opens, launched and closed for each test.
test.use({
  siteFile: {
    name: "Bakery",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      // An About page in the menu, so every page links to it.
      const about = "page-about" as PageId;
      site.pages[about] = { ...structuredClone(home), id: about, slug: "about", title: "About" };
      site.pageOrder.splice(1, 0, about);
      site.menu.items.push({
        id: "about-item" as never,
        kind: "page",
        pageId: about,
        hidden: false,
      });
      // A Section in the shared Footer, with two Headings every page shows.
      const heading = (id: string, text: string) => ({
        type: "Heading",
        props: { id, text, size: "medium", color: "default" },
      });
      site.layout.footer.push({
        type: "Section",
        props: {
          id: "footer-section",
          padding: { top: "m", bottom: "m" },
          gap: "medium",
          contentWidth: "medium",
          content: [heading("footer-hours", "Opening hours"), heading("footer-open", "Open daily")],
        },
      });
    },
  },
});

test.beforeEach(({ page: window }) => {
  page = window;
});

const canvas = () => editor(page).canvas;
const confirmation = () => page.getByRole("alertdialog");
const right = () => editor(page).right;
const steps = () => editor(page).undoSteps;
/** A quick action of the selected element (a hovered element shows a bar of its own too). */
const quickAction = (title: string) =>
  canvas()
    .locator(OVERLAY)
    .filter({ has: canvas().locator(SELECTED_OUTLINE) })
    .getByRole("button", { name: title, exact: true });

test("deleting a page says how many pages change, and undo brings it back", async () => {
  await right().getByRole("tab", { name: "Site" }).click();
  await page
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Actions for “About”" })
    .click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();

  // About is in the menu every page shows: Home, About and "Page not found".
  await expect(confirmation()).toHaveAccessibleName("Delete Page “About”?");
  await expect(confirmation()).toContainText(
    "3 pages of your site will change. You can undo it afterwards.",
  );
  await confirmation().getByRole("button", { name: "Delete Page" }).click();
  // Closed first: while it's open, the window behind it is hidden from the accessibility tree, so
  // About's button would count as gone whether or not it is (#2216). Undo is for the editor, too,
  // once the question has gone.
  await expectGone(confirmation(), "The confirmation “Delete Page “About”?”");
  // Deleted once Version History's version is saved (4.6).
  const about = page.getByRole("list", { name: "Pages" }).getByRole("button", { name: /^About/ });
  await expect(about).toHaveCount(0, UNTIL_SAVED);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(about).toHaveCount(1);
});

test("deleting an element of the shared Footer asks first; undo waits for the answer", async () => {
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
  const hours = canvas().getByRole("heading", { name: "Opening hours" });
  const open = canvas().getByRole("heading", { name: /^Open daily/ });

  // Typed in the Footer first.
  const field = open.locator("[contenteditable]");
  await field.hover();
  await field.click();
  await placeCaret(field, "end");
  await page.keyboard.type(" 8-6", { delay: 20 });
  await expect(open).toHaveText("Open daily 8-6");

  // Selected by clicking past the end of its text (clicking the text edits it), then deleted.
  const box = await hours.boundingBox();
  if (box === null) throw new Error("Heading not visible");
  await clickOnCanvas(hours, { position: { x: box.width * 0.97, y: box.height - 2 } });
  await quickAction("Delete").click();
  await expect(confirmation()).toHaveAccessibleName("Delete Heading from the Shared Footer?");
  await expect(confirmation()).toContainText("3 pages of your site will change.");

  // Undo, Delete and Duplicate do nothing while it asks: the typing stays, as the step it is.
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+d");
  await expect(confirmation()).toBeVisible();
  await expect(open).toHaveText("Open daily 8-6");
  await expect(steps().first()).toHaveText("Edited shared Heading text");

  await confirmation().getByRole("button", { name: "Delete" }).click();
  await expect(hours).toHaveCount(0);
  await expect(open).toHaveText("Open daily 8-6");
  await expect(steps()).toHaveText(
    ["Deleted shared Heading", "Edited shared Heading text", "Opened page"],
    UNTIL_SAVED,
  );

  // Two undo steps, and both redo.
  await page.locator(CANVAS_AREA).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(hours).toHaveCount(1);
  await expect(open).toHaveText("Open daily 8-6");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(open).toHaveText("Open daily");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(hours).toHaveCount(0);
  await expect(open).toHaveText("Open daily 8-6");

  // Esc cancels the question, and the element stays.
  const openBox = await open.boundingBox();
  if (openBox === null) throw new Error("Heading not visible");
  await clickOnCanvas(open, { position: { x: openBox.width * 0.97, y: openBox.height - 2 } });
  await quickAction("Delete").click();
  await expect(confirmation()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirmation()).toHaveCount(0);
  await expect(open).toHaveText("Open daily 8-6");
  await expect(steps().first()).toHaveText("Deleted shared Heading");
});

// Ask before changes that reach beyond this page (#2543): off, a change Undo brings back is made
// at once, with a notice that says what changed and offers Undo.
const pagesList = () => page.getByRole("list", { name: "Pages" });
const aboutRow = () => pagesList().getByRole("button", { name: /^About/ });
const aboutMenu = () => pagesList().getByRole("button", { name: "Actions for “About”" });
const settings = () => page.getByRole("dialog", { name: "Settings", exact: true });
const askFirstSetting = () =>
  settings().getByRole("checkbox", { name: "Ask before changes that reach beyond this page" });

/** Opens Settings › Interface. */
async function interfaceSettings(): Promise<void> {
  await page.keyboard.press("ControlOrMeta+Comma");
  await settings().getByRole("tab", { name: "Interface", exact: true }).click();
}

test("Don't ask me again stops the question; the notice offers Undo; Settings asks again (#2543)", async () => {
  await right().getByRole("tab", { name: "Site" }).click();
  await aboutMenu().click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await confirmation().getByRole("checkbox", { name: "Don't ask me again" }).check();
  await confirmation().getByRole("button", { name: "Delete Page" }).click();
  await expectGone(confirmation(), "The confirmation “Delete Page “About”?”");
  await expect(aboutRow()).toHaveCount(0, UNTIL_SAVED);
  // Where it's turned back on.
  const toasts = page.locator("[data-sonner-toast]");
  await expect(toasts.filter({ hasText: /won't ask before changes like this/ })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(aboutRow()).toHaveCount(1);

  // Asked no more: Delete has no "…" (T8), and the page goes at once, said with Undo.
  await aboutMenu().click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(aboutRow()).toHaveCount(0, UNTIL_SAVED);
  await expect(confirmation()).toHaveCount(0);
  const notice = toasts.filter({ hasText: "Deleted page “About” · 3 pages of your site changed" });
  await notice.getByRole("button", { name: "Undo" }).click();
  await expect(aboutRow()).toHaveCount(1);

  // Settings › Interface turns it back on, and Delete asks again.
  await interfaceSettings();
  await expect(askFirstSetting()).not.toBeChecked();
  await askFirstSetting().check();
  await settings().getByRole("button", { name: "Save" }).click();
  await expectGone(settings(), "Settings");
  await aboutMenu().click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await expect(confirmation()).toHaveAccessibleName("Delete Page “About”?");
});

test("keeps Ask before changes… off after a restart (#2543)", async ({ relaunch }) => {
  await interfaceSettings();
  await expect(askFirstSetting()).toBeChecked();
  await askFirstSetting().uncheck();
  await settings().getByRole("button", { name: "Save" }).click();
  await expectGone(settings(), "Settings");

  // Started again on the same user data (test.ts).
  ({ page } = await relaunch());
  await interfaceSettings();
  await expect(askFirstSetting()).not.toBeChecked();
  await settings().getByRole("button", { name: "Cancel" }).click();
  await expectGone(settings(), "Settings");
  // And Delete Page doesn't ask, so its item has no "…" (T8).
  await right().getByRole("tab", { name: "Site" }).click();
  await aboutMenu().click();
  await expect(page.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible();
});
