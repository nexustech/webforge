import type { Page } from "@playwright/test";
import { ACTION_BAR_ACTION, SELECTED_OUTLINE } from "@webforge/engine/puck-dom";
import { OPEN_WAIT } from "./budget.js";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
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
const toolbar = () => page.getByRole("toolbar", { name: "Canvas" });
const layersTools = () =>
  page.getByRole("region", { name: "Left panels" }).getByRole("toolbar", { name: "Layer actions" });
const tooltip = () => page.getByRole("tooltip");
/** The canvas chrome's tooltip, in the frame. */
const frameTip = () => canvas().locator(".wf-tip");

test("shows a toolbar's tooltips with their shortcuts, on hover and on the keyboard's focus", async () => {
  const left = page.getByRole("region", { name: "Left panels" });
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
  // A disabled button takes no pointer: its wrapper shows the tooltip.
  await hoverUntilShown(
    moveUp.locator(".."),
    tooltip(),
    page.getByRole("region", { name: "Right panels" }),
  );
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
