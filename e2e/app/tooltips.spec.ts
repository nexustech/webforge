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
import { focusByKey } from "./focus-by-key.js";
import { hoverUntilShown, moveOffUntilGone } from "./hover.js";
import { waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { failSaves, saveStatus } from "./save-status.js";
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
/** The one open, not the last one's still fading out beside it. */
const openTooltip = () => page.locator('[role="tooltip"]:not([data-state="closed"])');
/** The canvas chrome's tooltip, in the frame. */
const frameTip = () => canvas().locator(".wf-tip");

test("shows a toolbar's tooltips with their shortcuts, on hover and on the keyboard's focus", async () => {
  const left = editor(page).left;
  await hoverUntilShown(toolbar().getByRole("radio", { name: "Tablet" }), tooltip(), left);
  // Ctrl+2, or ⌘2 on a Mac.
  await expect(tooltip()).toHaveText(/^Tablet \(.+2\)$/);
  // Off it, onto the left panels: not the title bar's empty part, the window's drag area, which
  // passes the page no pointer events, nor the canvas, whose frame takes them from the editor's.
  const panels = await left.boundingBox();
  if (panels === null) throw new Error("The left panels aren't shown");
  await moveOffUntilGone(page, tooltip(), { x: panels.x + 40, y: panels.y + 40 });

  await focusByKey(toolbar().getByRole("radio", { name: "Mobile" }));
  await expect(tooltip()).toHaveText(/^Mobile \(.+3\)$/);
});

/** Long enough for a tooltip that opens on a focus, with no delay, to have opened. */
const TOOLTIP_WOULD_SHOW_MS = 500;

/** No tooltip shows, nor comes up in the time one that opens on a focus takes. */
async function expectNoTooltip(after: string): Promise<void> {
  // biome-ignore lint/suspicious/noPlaywrightWaitForTimeout: nothing to wait for: none may come up.
  await page.waitForTimeout(TOOLTIP_WOULD_SHOW_MS);
  expect(await tooltip().allTextContents(), after).toEqual([]);
}

/** The largest width a tooltip is drawn at, in CSS px: `max-w-72` in editor-ui's tooltip-parts.tsx, of
 * the interface's 14 px. */
const TOOLTIP_WIDEST = 252;

for (const { name, ...size } of [
  { name: "960 × 600", width: 960, height: 600 },
  { name: "1366 × 768", width: 1366, height: 768 },
  { name: "960 × 600 at 125%", width: 960, height: 600, zoom: 1.25 },
]) {
  test(`opens none on a focus the app gives back, so the next click isn't lost, at ${name} (#2836)`, async ({
    app,
  }) => {
    // Quarantined on macOS (#3257): it once looked for the folded left panels just before they folded.
    test.fixme(
      process.platform === "darwin" && name === "960 × 600",
      "#3257: the left panels folded after the test had looked, on macOS",
    );
    await waitForCanvas(page);
    const inner = await sizeWindow(app, page, size);
    const bar = page.getByRole("banner");
    const { left, leftStrip } = editor(page);

    // A failed save, its message read and closed with Escape: the button has the keyboard's focus.
    await failSaves(app, "read-only");
    if (await leftStrip.isVisible()) await leftStrip.getByRole("button", { name: "Add" }).click();
    await editor(page).addFromPanel("Sections", "Hero");
    await expect(saveStatus(page)).toHaveAttribute("data-status", "error");
    const notSaved = bar.getByRole("button", { name: "Not saved", exact: true });
    await notSaved.click();
    await expect(notSaved).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(notSaved).toHaveAttribute("aria-expanded", "false");

    // The menu gives it the focus back once something is chosen with the mouse.
    await chooseFromMenu(app, page, "View", "Use Advanced Mode");
    await expect(notSaved).toBeFocused();
    await expectNoTooltip("after the menu");
    // Its longest message, on pointing at it: wrapped, inside the window.
    await hoverUntilShown(notSaved, tooltip(), left);
    const box = await page.locator('[data-slot="tooltip-content"]').boundingBox();
    if (box === null) throw new Error("no tooltip drawn");
    // Rounded: at 125% it's drawn a hair over (252.00002 px, on macOS).
    expect(Math.round(box.width)).toBeLessThanOrEqual(TOOLTIP_WIDEST);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(inner.width);
    // Off it, near the window's foot: wrapped, it covers the top of the left panels. What's there may
    // show its own.
    await moveOffUntilGone(
      page,
      tooltip().filter({ hasText: /^Your changes aren't being saved/ }),
      { x: 60, y: inner.height - 60 },
    );

    // One click where the tooltip was opens the tab under it: by its place, as Playwright's own
    // click waits for whatever covers a control to go.
    const tab = left.getByRole("tab", { name: "Undo History" });
    const spot = await tab.boundingBox();
    if (spot === null) throw new Error("no tab");
    await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
    await expect(tab).toHaveAttribute("aria-selected", "true");
  });
}

test("opens none as a dialog or a menu closed with Escape gives the focus back, and does for the person's own keys (#2836)", async ({
  app,
}) => {
  await waitForCanvas(page);
  await sizeWindow(app, page, { width: 1366, height: 768 });
  const bar = page.getByRole("banner");
  const { left, right } = editor(page);
  const offIt = () => right.hover({ position: { x: 20, y: 200 } });

  // A dialog.
  const publish = bar.getByRole("button", { name: "Publish", exact: true });
  await publish.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(publish).toBeFocused();
  await offIt();
  await expectNoTooltip("after Publish");

  // A menu.
  const sizes = toolbar().getByRole("button", { name: /choose a device$/ });
  await sizes.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(sizes).toBeFocused();
  await offIt();
  await expectNoTooltip("after the page sizes");

  // Tab and Shift+Tab, an arrow in a group, whose focus moves in a timer, and F6.
  await publish.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(openTooltip()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(publish).toBeFocused();
  await expect(openTooltip()).toHaveText(/^Publish…/);
  await toolbar().getByRole("radio", { name: "Desktop" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(openTooltip()).toHaveText(/^Tablet /);
  // A tab that's an icon alone: Layers, in words, has no tooltip.
  const undoHistory = left.getByRole("tab", { name: "Undo History", exact: true });
  await undoHistory.focus();
  await publish.focus();
  await expectNoTooltip("after a focus with no key");
  await page.keyboard.press("F6");
  await expect(undoHistory).toBeFocused();
  await expect(openTooltip()).toContainText("Your recent steps");
});

test("a menu opened with a key shows its first item's tooltip, a field's Reset that's off, and closing it none (#2836)", async () => {
  await waitForCanvas(page);
  await editor(page).selectSection();
  const { right } = editor(page);
  await right.getByRole("tab", { name: "Style", exact: true }).click();
  // Beside a field's label, whose menu it opens: the arrow for its rows per device.
  const perDevice = right.getByRole("button", { name: "Space between elements on each device" });
  await perDevice.focus();
  await expectNoTooltip("after a focus with no key");
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveCount(1);
  const reset = menu.getByRole("menuitem", { name: "Reset to Default" });
  await expect(reset).toBeFocused();
  await expect(reset).toHaveAttribute("aria-disabled", "true");
  await expect(openTooltip()).toHaveText("Already the default.");
  // The tooltip, then the menu: Escape closes what opened last, the menu once the tooltip has gone.
  await page.keyboard.press("Escape");
  await expect(tooltip()).toHaveCount(0);
  await expect(menu).toBeVisible();
  await settled(reset, "Reset to Default");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(perDevice).toBeFocused();
  await expectNoTooltip("after the menu");
});

test("a focus that leaves the canvas opens a tooltip after a key there, not after the mouse (#2836)", async () => {
  await waitForCanvas(page);
  const { left } = editor(page);
  const tab = left.getByRole("tab", { name: "Undo History", exact: true });
  await tab.focus();

  // F6 pressed in the canvas goes on to the next part; Shift+F6 back to the tab last focused.
  await editor(page).selectHeading();
  await page.keyboard.press("Shift+F6");
  await expect(tab).toBeFocused();
  await expect(openTooltip()).toContainText("Your recent steps");

  // The mouse in the canvas, then the app moving the focus out, as a command does.
  await editor(page).selectHeading();
  await expect(tooltip()).toHaveCount(0);
  await tab.evaluate((element) =>
    (element as HTMLElement).focus({ focusVisible: true } as FocusOptions),
  );
  await expect(tab).toBeFocused();
  await expectNoTooltip("after the mouse");
});

test("opens the title bar's tooltips below its first row, which the window's own buttons are over (UR-16)", async ({
  app,
}) => {
  // Both columns open: Desktop, Tablet and Mobile are at the window's right edge whatever the
  // columns do, under Windows' own buttons, and Undo at its left, under macOS's traffic lights.
  await sizeWindow(app, page, { width: 1366, height: 768 });
  const bar = page.getByRole("banner");
  const firstRow = await bar.locator('[data-slot="title-bar"]').boundingBox();
  if (firstRow === null) throw new Error("The title bar's first row isn't shown");
  // Each reached from the far side of the window, which no tooltip before it is over.
  const { left, right } = editor(page);
  for (const [control, off] of [
    ...["Desktop", "Tablet", "Mobile"].map(
      (name) => [toolbar().getByRole("radio", { name }), left] as const,
    ),
    [bar.getByRole("button", { name: "Undo", exact: true }), right] as const,
  ]) {
    await hoverUntilShown(control, openTooltip(), off);
    const box = await page
      .locator('[data-slot="tooltip-content"]:not([data-state="closed"])')
      .boundingBox();
    expect
      .soft(box?.y, `the top of ${await openTooltip().textContent()}`)
      .toBeGreaterThanOrEqual(firstRow.y + firstRow.height);
  }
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
