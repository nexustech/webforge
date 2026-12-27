import type { Page } from "@playwright/test";
import {
  ACTION_BAR_ACTION,
  RICH_TEXT,
  RICH_TEXT_MENU,
  SELECTED_OUTLINE,
} from "@webforge/engine/puck-dom";
import { OPEN_WAIT } from "./budget.js";
import { chooseZoom, clickOnCanvas, settledFit, showDevice } from "./canvas-click.js";
import { placeCaret, selectText } from "./caret.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { hoverUntilShown } from "./hover.js";
import { waitForCanvas } from "./launch.js";
import { settled } from "./settled.js";
import { expect, test } from "./test.js";

// The editor's tooltips (#1011): on pointing at a control and on the keyboard's focus, with its
// shortcut, and why it's off when it is; the canvas's own controls and Puck's too, in the frame.

const STARTER_HEADING = "Welcome to our business";

/** The test's window: the fixture's app's (test.ts), taken as it opens. */
let page: Page;

// The fixture's app, launched and closed for each test. Its window taken as it opens, not the
// fixture's page, which waits for the canvas: only the starter heading is waited for here.
test.beforeEach(async ({ app }) => {
  page = await app.firstWindow();
  // A launch's first page, which a busy runner can take longer to draw (ADR 0014).
  await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING, { timeout: OPEN_WAIT });
});

const canvas = () => editor(page).canvas;
const toolbar = () => editor(page).toolbar;
const layersTools = () => editor(page).left.getByRole("toolbar", { name: "Layer actions" });
const tooltip = () => page.getByRole("tooltip");
/** The canvas chrome's tooltip, in the frame. */
const frameTip = () => canvas().locator(".wf-tip");

test("shows a toolbar's tooltips with their shortcuts, on hover and on the keyboard's focus", async () => {
  const left = editor(page).left;
  await hoverUntilShown(toolbar().getByRole("radio", { name: "Tablet" }), tooltip(), left);
  // Ctrl+2, or ⌘2 on a Mac.
  await expect(tooltip()).toHaveText(/^Tablet \(.+2\)$/);
  // Off it, onto the left panels: not the title bar's empty part, the window's drag area, which
  // passes the page no pointer events, nor the canvas, whose frame takes them from the editor's.
  // Twice, as a hand moves: the tooltip closes on a move after the pointer has left it.
  await left.hover({ position: { x: 20, y: 40 } });
  await left.hover({ position: { x: 30, y: 50 } });
  await expect(tooltip()).toHaveCount(0);

  // A key first, so the focus counts as the keyboard's.
  await page.keyboard.press("Shift");
  await toolbar().getByRole("radio", { name: "Mobile" }).focus();
  await expect(tooltip()).toHaveText(/^Mobile \(.+3\)$/);
});

test("says why a greyed-out Layers button is off", async () => {
  const moveUp = layersTools().getByRole("button", { name: "Move up" });
  await expect(moveUp).toBeDisabled();
  // It keeps the pointer while it's off: pointing at the button itself shows why (#2266).
  await hoverUntilShown(moveUp, tooltip(), editor(page).right);
  await expect(tooltip()).toContainText("Move up");
  await expect(tooltip()).toContainText("Nothing selected: select an element first.");
});

test("shows the canvas's own controls' tooltips, and Puck's, in place of the browser's", async () => {
  // The canvas styled and uncovered first (#1125): until then a click lands on the cover and
  // selects nothing. The only + is then a hovered section's, which comes and goes with the
  // pointer, and never stays under it for its tooltip.
  await waitForCanvas(page);
  const section = canvas().locator(".site-section");
  const box = await section.boundingBox();
  if (box === null) throw new Error("Section not visible");
  // The Section's bottom padding selects the Section itself.
  await clickOnCanvas(section, { position: { x: 10, y: box.height - 4 } });
  await expect(
    page.getByRole("navigation", { name: "Where the selection is" }).getByRole("button").last(),
  ).toHaveText("Section");

  // The selected Section's +, there while the pointer is on it: pointed at once.
  await canvas()
    .locator(SELECTED_OUTLINE)
    .getByRole("button", { name: "Add a section here" })
    .hover();
  await expect(frameTip()).toHaveText("Add a section here");
  // A site whose own rules would reach the tooltip, which sits in the site's body: added, read
  // and removed at once, so the canvas's layout never moves under the pointer.
  expect(
    await frameTip().evaluate((tip) => {
      const site = tip.ownerDocument.createElement("style");
      site.textContent =
        "body { letter-spacing: 3px; text-transform: uppercase; } div { margin: 20px; }";
      tip.ownerDocument.head.append(site);
      const style = getComputedStyle(tip);
      const read = [style.letterSpacing, style.textTransform, style.marginTop];
      site.remove();
      return read;
    }),
  ).toEqual(["normal", "none", "0px"]);

  const remove = canvas()
    .locator(ACTION_BAR_ACTION)
    .and(canvas().getByRole("button", { name: "Delete", exact: true }));
  // Once the bar has taken its place (#1462): a tip shows where the pointer rests.
  await settled(remove, "Delete");
  await remove.hover();
  await expect(frameTip()).toHaveText("Delete");
  // The browser's own tooltip is gone; the button keeps its name.
  await expect(remove).not.toHaveAttribute("title");
  await expect(remove).toHaveAttribute("aria-label", "Delete");
});

test("says why a canvas control is off, under its name (#2801)", async () => {
  // Quarantined on macOS (#2990): the text toolbar's Link… was once replaced while the test waited for
  // it to be still, its cause unknown.
  test.fixme(process.platform === "darwin", "#2990: the Link… button left the page on macOS");

  await waitForCanvas(page);
  // The starter page's first element of its Section: it can move down, not up.
  await editor(page).selectHeading();
  const moveUp = canvas()
    .locator(ACTION_BAR_ACTION)
    .and(canvas().getByRole("button", { name: "Move up", exact: true }));
  await settled(moveUp, "Move up");
  // Natively disabled, it still gets the pointer: only a real browser shows that.
  await expect(moveUp).toBeDisabled();
  await moveUp.hover();
  await expect(frameTip()).toHaveText("Move upAlready first.");
  await expect(moveUp).toHaveAccessibleName("Move up");

  // Text with only the caret in it: nothing for Link… to work on, until some is selected.
  await canvas().getByText("Tell visitors what you do and why they will love it.").click();
  const text = canvas().locator(`.site-text ${RICH_TEXT}`);
  await text.click();
  await placeCaret(text, "end");
  const link = canvas().locator(RICH_TEXT_MENU).getByRole("button", { name: "Link…" });
  await settled(link, "Link…");
  await expect(link).toBeDisabled();
  await link.hover();
  await expect(frameTip()).toHaveText("Link…No text selected: select some words first.");
  await selectText(text);
  await expect(link).toBeEnabled();
  // Off it onto the right panels: the quick-action bar covers the text.
  await hoverUntilShown(link, frameTip(), editor(page).right);
  await expect(frameTip()).toHaveText("Link…");
});

test("places a canvas tooltip by the width it's drawn at, whichever showed before (#2801)", async ({
  app,
}) => {
  // At 125% the text toolbar's Link… is near the page's right edge, by its scrollbar.
  await sizeWindow(app, page, { width: 960, height: 600, zoom: 1.25 });
  await waitForCanvas(page);
  await canvas().getByText("Tell visitors what you do and why they will love it.").click();
  await placeCaret(canvas().locator(`.site-text ${RICH_TEXT}`), "end");
  const action = (name: string) =>
    canvas()
      .locator(ACTION_BAR_ACTION)
      .and(canvas().getByRole("button", { name, exact: true }));
  await settled(action("Delete"), "Delete");
  for (const name of ["Link…", "Move down"]) {
    // From the bar's right end each time: the tooltip's last place was there.
    await action("Delete").hover();
    await expect(frameTip()).toHaveText("Delete");
    await action(name).hover();
    await expect(frameTip()).toHaveText(new RegExp(`^${name}.+`));
    const { left, width, middle, page } = await frameTip().evaluate((tip, name) => {
      const control = tip.ownerDocument.querySelector(`[data-wf-tip="${name}"]`) as Element;
      const box = control.getBoundingClientRect();
      const middle = box.left + box.width / 2;
      const { left, width } = tip.getBoundingClientRect();
      return { left, width, middle, page: tip.ownerDocument.documentElement.clientWidth };
    }, name);
    // Centred on its control, or as near as the page's edge lets it, 4 px in.
    const centred = Math.min(middle - width / 2, page - width - 4);
    expect(Math.abs(left - Math.max(4, centred))).toBeLessThan(1);
  }

  // A page narrower on screen than the reason: it wraps inside the page.
  await showDevice(page, "Mobile");
  await settledFit(page);
  await chooseZoom(page, "50%");
  await settled(action("Link…"), "Link…");
  await hoverUntilShown(action("Link…"), frameTip(), editor(page).right);
  await expect(frameTip()).toHaveText(/^Link….+/);
  const edges = await frameTip().evaluate((tip) => {
    const { left, right } = tip.getBoundingClientRect();
    return { left, right: tip.ownerDocument.documentElement.clientWidth - right };
  });
  expect(edges.left).toBeGreaterThan(3);
  expect(edges.right).toBeGreaterThan(3);
});
