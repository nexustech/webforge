import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import {
  ACTION_BAR,
  CANVAS,
  COMPONENT_ATTRIBUTE,
  LAYOUT,
  OVERLAY,
  RICH_TEXT,
} from "@webforge/engine/puck-dom";
import { clickOnCanvas, scrollCanvas, settledFit } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { dontPublish } from "./dont-publish.js";
import { openBothColumns, sizeWindow } from "./fits.js";
import { launchDesktopApp, waitForCanvas } from "./launch.js";
import { colourDistance, screenColours } from "./screen-colour.js";
import { clickSettled, settled } from "./settled.js";

// Selection chrome on the canvas (1.12): magenta outlines and the selected element's quick
// actions, each one labelled undo step.

let app: ElectronApplication;
let page: Page;

const STARTER_HEADING = "Welcome to our business";
const STARTER_TEXT = "Tell visitors what you do and why they will love it.";

test.beforeEach(async () => {
  app = await launchDesktopApp();
  page = await app.firstWindow();
  // Undo History is the left column's second tab, after Add.
  await page
    .getByRole("region", { name: "Left panels" })
    .getByRole("tab", { name: "Undo History" })
    .click();
  await waitForCanvas(page);
});

test.afterEach(async () => {
  await app.close();
});

const canvas = () => page.frameLocator(".editor__canvas iframe");
const steps = () => page.locator(".undo-history__step");
/** A quick action of the selected element (a hovered element shows a bar of its own too). */
const quickAction = (title: string) =>
  canvas()
    .locator(OVERLAY)
    .filter({ has: canvas().locator('.wf-outline[data-state="selected"]') })
    .getByRole("button", { name: title, exact: true });

/** The selected element's quick-action bar, which names it. */
const selectedBar = () =>
  canvas()
    .locator(OVERLAY)
    .filter({ has: canvas().locator('.wf-outline[data-state="selected"]') });

/**
 * Selects the heading by clicking past the end of its text (clicking the text edits it), at its
 * bottom edge: once it is selected, its quick actions sit over its top edge, below the Header.
 */
async function selectHeading(): Promise<void> {
  const heading = canvas().locator("h1");
  const box = await heading.boundingBox();
  if (box === null) throw new Error("Heading not visible");
  await clickOnCanvas(heading, { position: { x: box.width * 0.97, y: box.height - 2 } });
  await expect(quickAction("Move down")).toBeVisible();
}

test("shows Puck's canvas only: no Puck rail or panel, in Design or Content mode (#274)", async () => {
  const editor = page.locator(".editor__canvas");
  for (const mode of ["Design", "Content"] as const) {
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);
    await expect(editor.locator(LAYOUT.nav)).toBeHidden();
    await expect(editor.locator(LAYOUT.leftSidebar)).toBeHidden();
    await expect(editor.locator(LAYOUT.rightSidebar)).toBeHidden();
    // Webforge's Layers is the only one: Puck's rail had a "Layers" button too.
    await expect(editor.getByRole("button", { name: "Layers" })).toHaveCount(0);
    await expect(editor.getByRole("button", { name: "Add" })).toHaveCount(0);
  }
});

test.describe("selection chrome", () => {
  test("outlines the selected element in the accent, its bar the accent too (LF-1, LF-3)", async () => {
    await selectHeading();

    // The editor's accent, as the browser writes colours.
    const accent = await page.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.color = "var(--primary)";
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    const outline = canvas().locator('.wf-outline[data-state="selected"]');
    await expect(outline).toHaveCount(1);
    await expect(outline).toHaveCSS("outline-color", accent);
    await expect(outline).toHaveCSS("outline-style", "solid");
    await expect(canvas().locator(ACTION_BAR).first()).toHaveCSS("background-color", accent);
  });

  test("its buttons work while the element's text is being edited, the format menu with them (LF-3)", async () => {
    // Clicking the text edits it: the bar holds the format menu too.
    await canvas().getByText(STARTER_TEXT).click();
    await expect(quickAction("Bold")).toBeVisible();

    // A press on the bar keeps the text focused, so the menu stays and the button under the
    // pointer is the one clicked: once the bar has taken the menu in, as a person would (#1462).
    const where = await clickSettled(quickAction("Delete"), "Delete");

    await expect(canvas().getByText(STARTER_TEXT), where).toHaveCount(0);
  });

  test("moves, duplicates and deletes the selected element, one undo step each", async () => {
    await selectHeading();

    await quickAction("Move down").click();
    await expect(steps().first()).toHaveText("Moved Heading");
    await expect(canvas().locator(".site-section")).toContainText(
      `${STARTER_TEXT}${STARTER_HEADING}`,
    );

    await quickAction("Duplicate").click();
    await expect(steps().first()).toHaveText("Duplicated Heading");
    await expect(canvas().locator("h1")).toHaveCount(2);

    await quickAction("Delete").click();
    await expect(steps().first()).toHaveText("Deleted Heading");
    await expect(steps()).toHaveText([
      "Deleted Heading",
      "Duplicated Heading",
      "Moved Heading",
      "Opened page",
    ]);

    // The title bar's Undo: the delete's toast has an Undo button too (1.11).
    await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
    await expect(canvas().locator("h1")).toHaveCount(2);
  });
});

test.describe("keyboard and floating add", () => {
  test("arrows select, Alt+arrows move, Mod+D duplicates, Delete deletes; one step each", async () => {
    await selectHeading();

    await page.keyboard.press("ArrowDown");
    // The Text is selected now: its bar shows its label.
    await expect(quickAction("Move up")).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Alt+ArrowUp");
    await expect(steps().first()).toHaveText("Moved Text");
    await expect(canvas().locator(".site-section")).toContainText(
      `${STARTER_TEXT}${STARTER_HEADING}`,
    );

    await page.keyboard.press("ControlOrMeta+d");
    await expect(steps().first()).toHaveText("Duplicated Text");
    await page.keyboard.press("Delete");
    await expect(steps()).toHaveText([
      "Deleted Text",
      "Duplicated Text",
      "Moved Text",
      "Opened page",
    ]);
  });

  test("Alt+arrows move the selected element on Windows too, one step (#290)", async () => {
    // Ctrl+Alt+arrows rotate the screen on some PCs, so Windows has Alt+arrows as well.
    test.skip(process.platform === "darwin", "A Mac has only Cmd+Alt+arrows");
    await selectHeading();
    await page.keyboard.press("ArrowDown");
    await expect(quickAction("Move up")).toBeVisible();

    await page.keyboard.press("Alt+ArrowUp");

    await expect(steps().first()).toHaveText("Moved Text");
    await expect(canvas().locator(".site-section")).toContainText(
      `${STARTER_TEXT}${STARTER_HEADING}`,
    );
    await page.keyboard.press("ControlOrMeta+z");
    await expect(canvas().locator(".site-section")).toContainText(
      `${STARTER_HEADING}${STARTER_TEXT}`,
    );
  });

  test("leaves arrows and Delete to text being edited", async () => {
    const field = canvas().locator("h1 [contenteditable]");
    await field.hover();
    await field.click();
    await placeCaret(field, "end");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Delete");

    await expect(canvas().locator("h1")).toHaveText("Welcome to our busine");
    await expect(steps().first()).toHaveText("Edited Heading text");
  });

  test("Mod+arrows walk the page's tree: siblings, parent and first child (1.30)", async () => {
    await selectHeading();

    await page.keyboard.press("ControlOrMeta+ArrowRight");
    await expect(selectedBar()).toContainText("Text");
    await page.keyboard.press("ControlOrMeta+ArrowLeft");
    await expect(selectedBar()).toContainText("Heading");
    await page.keyboard.press("ControlOrMeta+ArrowUp");
    await expect(selectedBar()).toContainText("Section");
    await page.keyboard.press("ControlOrMeta+ArrowDown");
    await expect(selectedBar()).toContainText("Heading");
    // Walking selects only: no undo steps.
    await expect(steps()).toHaveText(["Opened page"]);
  });

  test("Enter edits the selected element's text; Backspace empties it first (1.30)", async () => {
    await selectHeading();
    await page.keyboard.press("Enter");
    await page.keyboard.type(" today");
    await expect(canvas().locator("h1")).toHaveText(`${STARTER_HEADING} today`);

    await selectHeading();
    await page.keyboard.press("Backspace");
    await page.keyboard.type("Fresh bread");

    await expect(canvas().locator("h1")).toHaveText("Fresh bread");
    await expect(steps().first()).toHaveText("Edited Heading text");
  });

  test("Backspace deletes an element with no text of its own; Mod+Backspace deletes any (1.30)", async () => {
    await selectHeading();
    await page.keyboard.press("ControlOrMeta+ArrowUp");
    await expect(selectedBar()).toContainText("Section");

    // A Mac's delete key is Backspace: a Section has no text to empty, so it goes.
    await page.keyboard.press("Backspace");
    await expect(steps().first()).toHaveText("Deleted Section");
    await expect(canvas().locator("h1")).toHaveCount(0);
    await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
    await expect(canvas().locator("h1")).toHaveCount(1);

    await selectHeading();
    await page.keyboard.press("ControlOrMeta+Backspace");
    await expect(steps().first()).toHaveText("Deleted Heading");
    await expect(canvas().locator("h1")).toHaveCount(0);
  });

  test("never deletes the element whose rich text is being edited (1.30)", async () => {
    const text = canvas().locator(".site-text");
    const editor = text.locator(RICH_TEXT);
    await canvas().getByText(STARTER_TEXT).click();
    await editor.click();
    await expect(editor).toBeFocused();
    await placeCaret(editor, "end");

    // Backspace deletes a letter, Mod+Backspace a word (on macOS, to the line's start), Delete
    // nothing at the end: all of them the text's.
    await page.keyboard.press("Backspace");
    await expect(text).toHaveText("Tell visitors what you do and why they will love it");
    await page.keyboard.press("ControlOrMeta+Backspace");
    await page.keyboard.press("Delete");

    await expect(text).toHaveCount(1);
    await expect(text).not.toHaveText(/love it$/);
    await expect(steps().first()).toHaveText("Edited Text text");
    await expect(steps()).not.toContainText(["Deleted Text"]);
  });

  test("Mod+/ and the chip keep the selected element off the website and show it; Edit edits its text (1.30)", async () => {
    await selectHeading();

    await page.keyboard.press("ControlOrMeta+/");
    await expect(steps().first()).toHaveText("Kept Heading off your website");
    await expect(canvas().locator("h1[data-webforge-hidden]")).toHaveCount(1);
    await quickAction("Show").click();
    await expect(steps().first()).toHaveText("Showed Heading");
    await quickAction("Don't publish").click();
    await expect(steps()).toHaveText([
      "Kept Heading off your website",
      "Showed Heading",
      "Kept Heading off your website",
      "Opened page",
    ]);

    await quickAction("Edit").click();
    await page.keyboard.type("!");
    await expect(canvas().locator("h1")).toHaveText(`${STARTER_HEADING}!`);
  });

  test("an unpublished element has a badge, which selects it and offers Show, one step (#1512)", async () => {
    await selectHeading();
    await page.keyboard.press("ControlOrMeta+/");
    await expect(steps().first()).toHaveText("Kept Heading off your website");

    const badge = canvas().locator(".wf-unpublished");
    await expect(badge).toHaveCount(1);
    const label = badge.getByRole("button", { name: "Not published: left out of your website" });
    await expect(label).toBeVisible();
    // Over the page, not dimmed with the element, in its own colours whatever the site's buttons have.
    expect(await badge.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
    expect(await label.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
      "rgb(51, 65, 85)",
    );

    // From the section around it, a click on the badge selects the heading again, offering Show.
    await quickAction("Select the surrounding element").click();
    await expect(badge.getByRole("button", { name: "Show", exact: true })).toHaveCount(0);
    await label.click();
    await expect(quickAction("Show")).toBeVisible();
    await badge.getByRole("button", { name: "Show", exact: true }).click();
    await expect(steps().first()).toHaveText("Showed Heading");
    await expect(badge).toHaveCount(0);
    await expect(canvas().locator("h1[data-webforge-hidden]")).toHaveCount(0);
  });

  test("Ctrl/Cmd-click selects several elements, deleted together; a plain click one again (1.31)", async () => {
    const panel = page.getByRole("region", { name: "Right panels" });
    await selectHeading();
    await canvas()
      .getByText(STARTER_TEXT)
      .click({ modifiers: ["ControlOrMeta"] });

    await expect(panel.getByText("2 elements selected")).toBeVisible();
    // The other selected element is outlined too (a stylesheet, which has no text on screen).
    const alsoSelected = () =>
      canvas()
        .locator("style[data-webforge-also-selected]")
        .evaluate((style) => style.textContent ?? "");
    await expect.poll(alsoSelected).toContain(`[${COMPONENT_ATTRIBUTE}="heading-1"]`);
    // Delete takes both, as one step; undo brings them back, both selected again (1.31).
    await page.keyboard.press("Delete");
    await expect(steps().first()).toHaveText("Deleted 2 elements");
    await expect(canvas().locator("h1")).toHaveCount(0);
    await expect(canvas().getByText(STARTER_TEXT)).toHaveCount(0);
    await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
    await expect(canvas().locator("h1")).toHaveCount(1);
    await expect(panel.getByText("2 elements selected")).toBeVisible();

    await selectHeading();
    await expect(panel.getByRole("heading", { name: "Heading", exact: true })).toBeVisible();
    await expect.poll(alsoSelected).toBe("");
  });

  test("refuses to delete a selection with the shared Header in it, saying why (1.31)", async () => {
    await selectHeading();
    const header = canvas().locator("header").first();
    const box = await header.boundingBox();
    if (box === null) throw new Error("Header not visible");
    await clickOnCanvas(header, {
      modifiers: ["ControlOrMeta"],
      position: { x: 4, y: box.height - 4 },
    });
    await expect(
      page.getByRole("region", { name: "Right panels" }).getByText("2 elements selected"),
    ).toBeVisible();

    await page.keyboard.press("Delete");

    await expect(
      page.getByText(
        "Elements of the shared Header or Footer, or of a shared section, are changed one at a time.",
      ),
    ).toBeVisible();
    await expect(canvas().locator("h1")).toHaveCount(1);
    await expect(steps()).toHaveText(["Opened page"]);
  });

  test("breadcrumbs follow the selection, select on click and outline on hover (1.30)", async () => {
    const crumbs = page.getByRole("navigation", { name: "Where the selection is" });
    await selectHeading();
    await expect(crumbs.getByRole("button")).toHaveText([/.+/, "Section", "Heading"]);

    await crumbs.getByRole("button", { name: "Heading" }).hover();
    await expect(canvas().locator("h1[data-wf-outlined], [data-wf-outlined] h1")).toHaveCount(1);
    await crumbs.getByRole("button", { name: "Section" }).click();
    await expect(selectedBar()).toContainText("Section");
    await expect(crumbs.getByRole("button")).toHaveText([/.+/, "Section"]);
    // Selecting moves nothing: no undo step.
    await expect(steps()).toHaveText(["Opened page"]);
  });

  test("a breadcrumb's outline goes when its step does, the pointer still on it (#253 review)", async () => {
    const crumbs = page.getByRole("navigation", { name: "Where the selection is" });
    await selectHeading();
    await crumbs.getByRole("button", { name: "Heading" }).hover();
    await expect(canvas().locator("[data-wf-outlined]")).toHaveCount(1);

    // Delete while the pointer is on the Heading's step: the step goes, and so does the outline.
    await canvas().locator("body").press("Delete");

    await expect(steps().first()).toHaveText("Deleted Heading");
    await expect(canvas().locator("[data-wf-outlined]")).toHaveCount(0);
  });

  test("F2 renames the selected element in a dialog, one step (1.30)", async () => {
    await selectHeading();
    await page.keyboard.press("F2");
    const dialog = page.getByRole("dialog", { name: "Rename Heading" });
    await dialog.getByRole("textbox").fill("Welcome");
    await dialog.getByRole("button", { name: "Rename" }).click();

    await expect(steps().first()).toHaveText("Renamed Heading to “Welcome”");
    const crumbs = page.getByRole("navigation", { name: "Where the selection is" });
    await expect(crumbs.getByRole("button").last()).toHaveText("Welcome");
  });

  test("adds a section with the floating + below a section, chosen in the Add panel", async () => {
    const section = canvas().locator(".site-section");
    const box = await section.boundingBox();
    if (box === null) throw new Error("Section not visible");
    // The Section's bottom padding selects the Section itself.
    await section.click({ force: true, position: { x: 10, y: box.height - 4 } });

    await canvas().getByRole("button", { name: "Add a section here" }).click();
    await page
      .getByRole("region", { name: "Left panels" })
      .getByRole("button", { name: "Section", exact: true })
      .click();
    await page
      .getByRole("region", { name: "Left panels" })
      .getByRole("tab", { name: "Undo History" })
      .click();

    await expect(steps().first()).toHaveText("Added Section");
    await expect(canvas().locator(".site-section")).toHaveCount(2);
  });

  test("a hovered section's + stays under the pointer, says what it does and adds there (#1129)", async () => {
    // The real pointer, moved as a hand moves it. A locator's hover or click first scrolls its
    // target into view and checks it; driven that way, the + was sometimes gone before the
    // pointer got there, with the Section no longer hovered.
    const section = canvas().locator(".site-section");
    const box = await section.boundingBox();
    if (box === null) throw new Error("Section not visible");
    // Hovered, not selected: the Section's bottom padding, under the pointer.
    await page.mouse.move(box.x + 10, box.y + box.height - 4);
    await expect(canvas().locator('.wf-outline[data-state="selected"]')).toHaveCount(0);
    const plus = canvas()
      .locator('.wf-outline[data-state="hover"]')
      .getByRole("button", { name: "Add a section here" });
    await expect(plus).toBeVisible();
    const at = await plus.boundingBox();
    if (at === null) throw new Error("+ not visible");
    const x = at.x + at.width / 2;

    // Up into the Section's padding, then onto the + as a hand aims at it: into its top half,
    // still over the Section, and on to its centre, on the Section's bottom edge. The + is in
    // Puck's overlay, out of the Section's wrapper, so Puck's hover alone would end on it.
    await page.mouse.move(x - 60, at.y - 8, { steps: 5 });
    await page.mouse.move(x, at.y + at.height / 2, { steps: 10 });
    await expect(canvas().locator(".wf-tip")).toHaveText("Add a section here");
    // Its bottom half, over the Footer, then its top half, over the Section: still there.
    await page.mouse.move(x, at.y + at.height - 4, { steps: 3 });
    await page.mouse.move(x, at.y + 4, { steps: 3 });
    await expect(plus).toBeVisible();
    await expect(canvas().locator(".wf-tip")).toHaveText("Add a section here");
    await page.mouse.down();
    await page.mouse.up();
    await page
      .getByRole("region", { name: "Left panels" })
      .getByRole("button", { name: "Section", exact: true })
      .click();
    await page
      .getByRole("region", { name: "Left panels" })
      .getByRole("tab", { name: "Undo History" })
      .click();

    await expect(steps().first()).toHaveText("Added Section");
    await expect(canvas().locator(".site-section")).toHaveCount(2);
    // After the hovered Section, not before it.
    await expect(canvas().locator(".site-section").first().locator("h1")).toHaveCount(1);
  });
});

// The bar of a text being edited holds its format menu, and at Fit it's wider than the page: it
// wraps onto more rows, no wider than the page, rather than running off it (#1849).
test.describe("the bar of a text being edited (#1849)", () => {
  /** Where the selected element's bar is against the page and the text, in the page's pixels. */
  const barPlace = () =>
    selectedBar()
      .locator(ACTION_BAR)
      .evaluate((bar) => {
        const doc = bar.ownerDocument;
        const view = doc.documentElement.clientWidth;
        const box = bar.getBoundingClientRect();
        const overlaps = (rect: DOMRect) =>
          rect.width > 0 &&
          Math.min(rect.right, box.right) > Math.max(rect.left, box.left) &&
          Math.min(rect.bottom, box.bottom) > Math.max(rect.top, box.top);
        // The text being edited, line by line, and the caret's line.
        const edited = doc.activeElement;
        let lines: DOMRect[] = [];
        if (edited !== null) {
          const range = doc.createRange();
          range.selectNodeContents(edited);
          lines = [...range.getClientRects()];
        }
        const selection = doc.getSelection();
        const caret = selection?.rangeCount
          ? selection.getRangeAt(0).getClientRects()[0]
          : undefined;
        // Each control's row, by its top: what a toggle mustn't change.
        const controls = [...bar.querySelectorAll("button, select")].map((control) => {
          const rect = control.getBoundingClientRect();
          return {
            name:
              control.getAttribute("aria-label") ??
              control.getAttribute("title") ??
              control.textContent ??
              "",
            top: rect.top,
            inside: rect.left >= -0.5 && rect.right <= view + 0.5,
            height: rect.height,
          };
        });
        const tops = controls.map((control) => control.top);
        const shortest = Math.min(...controls.map((control) => control.height));
        return {
          editing: edited?.getAttribute("contenteditable") === "true",
          width: Math.round(box.width),
          view,
          // On more than one row: tops further apart than half a control.
          wrapped: Math.max(...tops) - Math.min(...tops) > shortest / 2,
          outside: controls.filter((control) => !control.inside).map((control) => control.name),
          overText: lines.filter(overlaps).length,
          overCaret: caret !== undefined && overlaps(caret),
          // Rounded from the bar's top, not each on its own: a slide of the bar by part of a pixel,
          // as a sideways scroll makes, moves no row (#1850).
          rowsOf: controls.map((control) => `${control.name}@${Math.round(control.top - box.top)}`),
        };
      });

  /**
   * Edits the starter Text, then checks its bar: inside the page, and over no line of the text
   * nor its caret. Returns where the bar is.
   */
  async function editedBarClear(named: string) {
    await canvas().getByText(STARTER_TEXT).click();
    await expect(quickAction("Bold")).toBeVisible();
    await settled(quickAction("Delete"), "Delete");
    const place = await barPlace();
    expect(place.editing).toBe(true);
    expect(
      place.outside,
      `${named}: the bar is ${place.width} px on a ${place.view} px page`,
    ).toEqual([]);
    expect(place.overText, `${named}: the bar covers the text being edited`).toBe(0);
    expect(place.overCaret, `${named}: the bar covers the caret's line`).toBe(false);
    return place;
  }

  /**
   * Each of the bar's controls, pressed where it is, with no scroll: its centre must be its own
   * (`settled`), in the part of the page the canvas shows (#1850).
   */
  async function everyControlPressable(): Promise<void> {
    const controls = selectedBar().locator(ACTION_BAR).locator("button, select");
    const count = await controls.count();
    expect(count).toBeGreaterThan(10);
    for (let n = 0; n < count; n += 1) {
      const control = controls.nth(n);
      const name = (await control.getAttribute("aria-label")) ?? `control ${n}`;
      await settled(control, name, { scroll: false });
    }
  }

  // 125% interface text in the small window: the bar's size on screen grows with it. At Fit there
  // the page is narrower than the bar, which wraps. At 100% the page is wider than the canvas, and
  // the bar stays in the part of it that shows (#1850).
  for (const each of [
    { width: 960, height: 600, scale: "Fit", wraps: true },
    { width: 960, height: 600, scale: "100%" },
    { width: 1366, height: 768, scale: "Fit" },
    { width: 1366, height: 768, scale: "100%" },
    { width: 960, height: 600, zoom: 1.25, scale: "Fit", wraps: true },
    { width: 960, height: 600, zoom: 1.25, scale: "100%" },
  ]) {
    const named = `${each.width} × ${each.height}${each.zoom === undefined ? "" : ", 125% text"}, ${each.scale}`;
    test(`keeps every button on the page and off the text being edited, its rows still, ${named}`, async () => {
      await sizeWindow(app, page, each);
      await settledFit(page);
      if (each.scale !== "Fit") {
        await page
          .getByRole("toolbar", { name: "Canvas" })
          .getByRole("combobox", { name: "Zoom" })
          .selectOption(each.scale);
      }
      const before = await editedBarClear(named);
      if (each.wraps === true) expect(before.wrapped).toBe(true);
      await everyControlPressable();

      // Bold pressed: the same rows, nothing moved between them.
      await clickSettled(quickAction("Bold"), "Bold");
      await expect(quickAction("Bold")).toHaveClass(/_ActionBarAction--active_/);
      const after = await barPlace();
      expect(after.rowsOf).toEqual(before.rowsOf);
      expect(after.overCaret).toBe(false);
      if (each.scale === "Fit") return;

      // Scrolled sideways to the far right, where the canvas's gutter shows, and back: the bar
      // slides to stay in the part of the page that shows, its rows as they were (#1850).
      for (const side of ["right", "left"] as const) {
        const scrolled = await scrollCanvas(page, side);
        if (side === "right") expect(scrolled, "the canvas scrolls sideways").toBeGreaterThan(0);
        await settled(quickAction("Delete"), "Delete", { scroll: false });
        const slid = await barPlace();
        expect(slid.rowsOf, `${named}, scrolled to the ${side}`).toEqual(after.rowsOf);
        expect(slid.overText).toBe(0);
        expect(slid.overCaret).toBe(false);
        await everyControlPressable();
      }
    });
  }

  test("keeps a bar that fits the page on one row, as wide as what it holds", async () => {
    await sizeWindow(app, page, { width: 960, height: 600 });
    await settledFit(page);
    // Selected, not edited: no format menu, a bar well inside the page. Placed in a narrow box, it
    // mustn't shrink to that and wrap.
    await selectHeading();
    await settled(quickAction("Delete"), "Delete");
    const place = await barPlace();
    expect(place.wrapped, `the Heading's bar: ${place.rowsOf.join(", ")}`).toBe(false);
    expect(place.outside).toEqual([]);
  });

  test("goes below a text at the page's top, where there's no room above, clear of it", async () => {
    await sizeWindow(app, page, { width: 960, height: 600 });
    await openBothColumns(page);
    await settledFit(page);
    // The Header left off this page and the Heading deleted: the Text is the page's first.
    await selectHeading();
    await clickSettled(quickAction("Delete"), "Delete");
    await expect(canvas().locator("h1")).toHaveCount(0);
    await dontPublish(page, "Header");
    await expect(canvas().locator(".site-header")).toHaveCount(0);
    await editedBarClear("the page's top");
  });
});

// LF-2: the page sits flush on the editor's own backdrop, with nothing drawn round it. Puck's
// canvas pads the page by 24 px at its sides and bottom, and what shows through that padding was
// Puck's layout surface, a light band round the page, with Puck's outline along its edge (#1902).
test.describe("the backdrop round the page (#1902)", () => {
  /** How far outside the page's edge each sample is, in the window's pixels. */
  const OUTSIDE = 4;

  /** Points just outside the page's edges that the canvas shows, and the backdrop's colour. */
  const round = () =>
    page.evaluate(
      ({ scrollerSelector, outside }) => {
        const scroller = document.querySelector<HTMLElement>(`.editor__canvas ${scrollerSelector}`);
        const frame = document.querySelector(".editor__canvas iframe");
        const panel = document.querySelector(".canvas-backdrop");
        if (scroller === null || frame === null || panel === null) {
          throw new Error("No canvas, page or backdrop");
        }
        const shown = scroller.getBoundingClientRect();
        const right = shown.left + scroller.clientWidth;
        const bottom = shown.top + scroller.clientHeight;
        const edge = frame.getBoundingClientRect();
        const middleY = (Math.max(edge.top, shown.top) + Math.min(edge.bottom, bottom)) / 2;
        const middleX = (Math.max(edge.left, shown.left) + Math.min(edge.right, right)) / 2;
        const points: { where: string; at: [number, number] }[] = [];
        if (edge.left - outside > shown.left) {
          points.push({ where: "left of the page", at: [edge.left - outside, middleY] });
        }
        if (edge.right + outside < right) {
          points.push({ where: "right of the page", at: [edge.right + outside, middleY] });
        }
        if (edge.bottom + outside < bottom) {
          points.push({ where: "below the page", at: [middleX, edge.bottom + outside] });
        }
        const backdrop = (getComputedStyle(panel).backgroundColor.match(/\d+/g) ?? [])
          .slice(0, 3)
          .map(Number);
        return { points, backdrop };
      },
      { scrollerSelector: CANVAS, outside: OUTSIDE },
    );

  /** Each edge of the page the canvas shows whose colour just outside isn't the backdrop's. */
  async function bands(named: string): Promise<string[]> {
    const { points, backdrop } = await round();
    expect(points.length, `${named}: some of the canvas shows past the page`).toBeGreaterThan(0);
    const [red = 0, green = 0, blue = 0] = backdrop;
    const drawn = await screenColours(
      page,
      points.map((each) => each.at),
    );
    return points.flatMap((each, at) => {
      const colour = drawn[at] ?? [0, 0, 0];
      return colourDistance(colour, [red, green, blue]) > 2
        ? [
            `${named}, ${each.where}: rgb(${colour.join(", ")}), not the backdrop's rgb(${red}, ${green}, ${blue})`,
          ]
        : [];
    });
  }

  for (const size of [
    { width: 960, height: 600 },
    { width: 1366, height: 768 },
  ]) {
    for (const theme of ["dark", "light"] as const) {
      test(`shows the editor's backdrop round the page, ${size.width} × ${size.height}, ${theme}`, async () => {
        // The editor reads its appearance as it starts: launched again in Light.
        if (theme !== "dark") {
          await app.close();
          app = await launchDesktopApp({ theme });
          page = await app.firstWindow();
          await waitForCanvas(page);
        }
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await sizeWindow(app, page, size);
        const toolbar = page.getByRole("toolbar", { name: "Canvas" });
        const zoom = toolbar.getByRole("combobox", { name: "Zoom" });
        const frame = page.locator(".editor__canvas iframe");
        const faults: string[] = [];
        for (const device of ["Mobile", "Tablet", "Desktop"]) {
          await toolbar.getByRole("radio", { name: device }).click();
          // Fit chosen too: a device view chosen within a second of a zoom the canvas showed
          // already keeps that zoom (#1905).
          await zoom.selectOption("fit");
          await settledFit(page);
          faults.push(...(await bands(`${device} at Fit`)));
          await zoom.selectOption("100%");
          await settled(frame, "the page", { at: false, scroll: false });
          faults.push(...(await bands(`${device} at 100%`)));
          // A page wider than the canvas: the canvas's padding shows past its right edge once
          // scrolled there.
          if ((await scrollCanvas(page, "right")) > 0) {
            await settled(frame, "the page", { at: false, scroll: false });
            faults.push(...(await bands(`${device} at 100%, scrolled right`)));
            await scrollCanvas(page, "left");
          }
        }
        expect(faults).toEqual([]);
      });
    }
  }
});
