import { type ElectronApplication, expect, type Locator, type Page, test } from "@playwright/test";
import { ACTION_BAR } from "@webforge/engine/puck-dom";
import { clickOnCanvas, overlapping, selectSection, sideBandOnPage } from "./canvas-click.js";
import { launchDesktopApp, waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { settled } from "./settled.js";
import { windowAxe } from "./window-axe.js";

// Spacing handles on the canvas (1.32, F-ED-25): grips on the selected element's edges set its
// padding and margin, each drag one labelled undo step; Esc cancels a drag.

let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  app = await launchDesktopApp();
  page = await app.firstWindow();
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
const panel = () => page.getByRole("region", { name: "Right panels" });
/** Undo History's steps, newest first, down to "Opened page". */
const steps = () => page.locator(".undo-history__step");
const grip = (property: "padding" | "margin", side: "top" | "bottom") =>
  canvas().locator(`.wf-grip[data-property="${property}"][data-side="${side}"]`);

/** A device view in the canvas toolbar (1.15). */
const deviceView = (name: "Desktop" | "Tablet" | "Mobile") =>
  page.getByRole("toolbar", { name: "Canvas" }).getByRole("radio", { name });

/**
 * Records the canvas's first section's `property` in each frame the window draws from now until it
 * is `until`: a px side shows at once, with no frame of the section with none (#1944). From the
 * editor's window, finding the canvas's section again each frame, so a canvas drawn anew is
 * followed rather than its old document's last frame kept.
 */
async function recordUntil(property: string, until: string): Promise<void> {
  await page.evaluate(
    ([property, until]) => {
      const seen: string[] = [];
      Object.assign(window, { wfSeen: seen });
      const sample = () => {
        const frame = document.querySelector<HTMLIFrameElement>(".editor__canvas iframe");
        const section = frame?.contentDocument?.querySelector(".site-section");
        const view = frame?.contentWindow;
        if (section !== null && section !== undefined && view !== null && view !== undefined) {
          seen.push(view.getComputedStyle(section).getPropertyValue(property));
        }
        if (seen.at(-1) !== until && seen.length < 600) requestAnimationFrame(sample);
      };
      sample();
    },
    [property, until] as const,
  );
}

/**
 * Expects the frames {@link recordUntil} recorded to show `property` only as it was, `before`, and
 * then as it is, `after`: never the side with neither, while the canvas's CSS is compiled again.
 */
async function expectOnly(
  section: Locator,
  property: string,
  before: string,
  after: string,
): Promise<void> {
  await expect(section).toHaveCSS(property, after);
  const recorded = () => page.evaluate(() => (window as unknown as { wfSeen: string[] }).wfSeen);
  // The recording reaches it at the next frame it draws, which can be after the check above saw it
  // (macOS CI). Within 5 s, or it fails with the values each frame showed, a repeat written once.
  await expect
    .poll(
      async () =>
        (await recorded()).filter((value, index, all) => value !== all[index - 1]).join(" > "),
      { timeout: 5_000 },
    )
    .toMatch(new RegExp(`(^| > )${after}$`));
  const seen = await recorded();
  expect(
    [...new Set(seen)].filter((value) => value !== before && value !== after),
    `frame by frame: ${[...new Set(seen)].join(" > ")}`,
  ).toEqual([]);
}

/** Selects the heading by clicking past the end of its text, at its bottom edge. */
async function selectHeading(): Promise<void> {
  const heading = canvas().locator(".site-heading");
  const box = await heading.boundingBox();
  if (box === null) throw new Error("Heading not visible");
  await clickOnCanvas(heading, { position: { x: box.width * 0.97, y: box.height - 2 } });
  await expect(panel().getByRole("heading", { name: "Heading", exact: true })).toBeVisible();
}

/**
 * Presses on `handle` and moves the mouse `by` pixels down (up if negative), without letting go:
 * once it has settled, a press at its centre its own. A grip moves after it first shows, as the
 * site's styles give its element's padding, and Puck draws the bar over it before moving it (#1825).
 */
async function dragBy(handle: ReturnType<typeof grip>, by: number): Promise<void> {
  const box = await settled(handle, "the grip");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + by, { steps: 8 });
}

test("drags a section's padding as one step, shown live; Esc cancels a drag", async () => {
  const section = canvas().locator(".site-section");
  await selectSection(page);

  // Far into the section: the largest size.
  await dragBy(grip("padding", "top"), 300);
  await expect(canvas().locator(".wf-grip-readout")).toHaveText("Space inside Top: XL");
  await expect(section).toHaveClass(/(^| )px-4 pt-32 pb-16( |$)/);
  await expect(section).toHaveCSS("padding-top", "128px");
  await page.mouse.up();

  await expect(steps()).toHaveCount(2);
  await expect(steps().first()).toHaveText("Changed Section space inside");
  await expect(canvas().locator(".wf-grip-readout")).toHaveCount(0);
  const top = panel().getByRole("radiogroup", { name: "Space inside Top" });
  await panel().getByRole("tab", { name: "Style" }).click();
  await expect(top.getByRole("radio", { name: "XL", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // Esc cancels a drag even with Shift held: no step, the padding as it was.
  await dragBy(grip("padding", "top"), -300);
  await page.keyboard.down("Shift");
  await page.keyboard.press("Escape");
  await page.keyboard.up("Shift");
  await page.mouse.up();
  await expect(section).toHaveCSS("padding-top", "128px");
  await expect(steps()).toHaveCount(2);
  // The section stays selected.
  await expect(panel().getByRole("heading", { name: "Section", exact: true })).toBeVisible();
});

test("drags a Medium Section's padding on its column, the section a band across the page (#643)", async () => {
  const section = canvas().locator(".site-section");
  const column = canvas().locator(".site-section > .site-section-column");
  await selectSection(page);
  await panel().getByRole("tab", { name: "Style" }).click();
  await panel().getByLabel("Content width", { exact: true }).selectOption("medium");
  await expect(column).toHaveCSS("padding-top", "64px");
  await expect(section).toHaveCSS("padding-top", "0px");

  // The padding grips sit over the column, however wide the canvas is, once they have measured
  // it after the width changed.
  await expect(async () => {
    const [held, grips] = await Promise.all(
      [column, canvas().locator(".wf-padding-grips")].map((each) => each.boundingBox()),
    );
    if (!held || !grips) throw new Error("Section not visible");
    for (const side of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(grips[side] - held[side])).toBeLessThan(2);
    }
  }).toPass();

  // From the column's 64 px, far in: the largest size, on the column.
  await dragBy(grip("padding", "top"), 300);
  await expect(canvas().locator(".wf-grip-readout")).toHaveText("Space inside Top: XL");
  await page.mouse.up();
  await expect(column).toHaveCSS("padding-top", "128px");
  await expect(section).toHaveCSS("padding-top", "0px");
  await expect(steps().first()).toHaveText("Changed Section space inside");
});

test("drags a heading's margin on Mobile; hidden in Content mode", async () => {
  await page
    .getByRole("toolbar", { name: "Canvas" })
    .getByRole("radio", { name: "Mobile" })
    .click();
  await selectHeading();
  await expect(grip("padding", "top")).toHaveCount(0);

  await dragBy(grip("margin", "bottom"), 200);
  await page.mouse.up();

  await expect(steps().first()).toHaveText("Changed Heading space outside on Mobile");
  await expect(canvas().locator(".site-heading")).toHaveClass(/(^| )max-md:mb-24( |$)/);

  await page.getByRole("radio", { name: "Content", exact: true }).click();
  await expect(canvas().locator(".wf-grip")).toHaveCount(0);
});

test("keeps clicks on a selected section's padding and its elements selecting them", async () => {
  await selectSection(page);
  await expect(grip("padding", "bottom")).toBeVisible();

  // An element inside the selected section, then the section again by its padding.
  await selectHeading();
  await selectSection(page);
  // In the middle of its bottom padding too, where the grips are not.
  await selectHeading();
  const section = canvas().locator(".site-section");
  const box = await section.boundingBox();
  if (box === null) throw new Error("Section not visible");
  await section.click({ force: true, position: { x: box.width / 2, y: box.height - 16 } });
  await expect(panel().getByRole("heading", { name: "Section", exact: true })).toBeVisible();
  // Only the opened page: selecting is no step.
  await expect(steps()).toHaveCount(1);
});

test("clicks a grip to choose a size, one step; reaches the grips by keyboard; Esc changes nothing (#1830)", async () => {
  const section = canvas().locator(".site-section").first();
  await selectSection(page);
  const top = grip("padding", "top");
  const box = await settled(top, "the grip");

  // A click without a drag opens the sizes beside the grip.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const picker = page.getByRole("menu", { name: "Space inside Top" });
  await expect(picker.getByRole("menuitemradio", { name: "M", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  // Beside the grip, past the band its side takes: never over what it sets (#1830).
  const opened = await picker.boundingBox();
  if (opened === null) throw new Error("no picker box");
  expect(overlapping(opened, box)).toBe(false);
  expect(overlapping(opened, await sideBandOnPage(section, "padding", "top"))).toBe(false);
  await picker.getByRole("menuitemradio", { name: "L", exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(section).toHaveCSS("padding-top", "96px");
  await expect(steps().first()).toHaveText("Changed Section space inside");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(section).toHaveCSS("padding-top", "64px");

  // The keyboard: Tab from the selected element's toolbar reaches its grips, the arrows move
  // between them, and Enter opens one's sizes; Esc closes them, the focus back on the grip.
  await expect(steps()).toHaveCount(2);
  const bar = canvas().locator(`${ACTION_BAR} button`).last();
  await bar.focus();
  await page.keyboard.press("Tab");
  const focused = canvas().locator(".wf-grip:focus");
  await expect(focused).toHaveAttribute("data-side", "top");
  await page.keyboard.press("ArrowRight");
  await expect(focused).toHaveAttribute("data-side", "right");
  await page.keyboard.press("Enter");
  const right = page.getByRole("menu", { name: "Space inside Right" });
  await expect(right).toBeVisible();
  // Opened from the keyboard too, it covers neither the grip nor the side it sets (#1830).
  const shown = await right.boundingBox();
  // The menu has the focus now: the grip by its side.
  const gripBox = await canvas()
    .locator('.wf-grip[data-property="padding"][data-side="right"]')
    .boundingBox();
  if (shown === null || gripBox === null) throw new Error("no picker or grip box");
  expect(overlapping(shown, gripBox)).toBe(false);
  expect(overlapping(shown, await sideBandOnPage(section, "padding", "right"))).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(focused).toHaveAttribute("data-side", "right");
  await expect(steps()).toHaveCount(2);
  // Enter didn't start editing the section's text, and the section is still selected.
  // (Puck makes text under the pointer editable, so it's the focus that would show it.)
  await expect(canvas().locator("[contenteditable]:focus")).toHaveCount(0);
  await expect(panel().getByRole("heading", { name: "Section", exact: true })).toBeVisible();
});

test("takes a side in px in Advanced mode, from the grip and the Edit panel; Custom in Simple (C4a, #1830)", async () => {
  const section = canvas().locator(".site-section").first();
  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await selectSection(page);
  const top = grip("padding", "top");
  const box = await settled(top, "the grip");

  // The grip's sizes, then Size in px…: a popover in the menu's place, its field focused (a
  // menu holds only its items, #1943's review).
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const picker = page.getByRole("menu", { name: "Space inside Top" });
  await picker.getByRole("menuitem", { name: "Size in px…" }).click();
  await expect(picker).toHaveCount(0);
  const popover = page.getByRole("dialog", { name: "Space inside Top" });
  const px = popover.getByRole("textbox", { name: "Size in px" });
  await expect(px).toBeFocused();
  // It names the sides Enter sets and the px it takes, before anything is typed (#1945).
  await expect(px).toHaveAccessibleDescription("Sets Top 0 to 400");
  await expect(popover.getByText("Sets Top", { exact: true })).toBeVisible();
  await expect(popover.getByText("0 to 400", { exact: true })).toBeVisible();
  // A wrong px's problem takes the range's line, the popover and its field staying put (UI
  // rules §1): nothing moves under the pointer.
  const where = async () => ({ popover: await popover.boundingBox(), px: await px.boundingBox() });
  const before = await where();
  await px.pressSequentially("401");
  await px.press("Enter");
  await expect(popover.getByText("Use a whole number from 0 to 400.")).toBeVisible();
  expect(await where()).toEqual(before);
  await px.fill("");
  await expect(popover.getByText("0 to 400", { exact: true })).toBeVisible();
  await px.pressSequentially("13");
  await expect(px).toHaveValue("13");
  // The popover with its field passes axe, as the window does (#1943's review).
  expect(await windowAxe(page)).toEqual([]);
  // Each frame from Enter until the new class is compiled shows the old size or the new (#1944).
  await recordUntil("padding-top", "13px");
  await px.press("Enter");
  await expect(popover).toHaveCount(0);
  await expect(top).toBeFocused();
  await expectOnly(section, "padding-top", "64px", "13px");
  await expect(section).toHaveClass(/(^| )pt-\[13px\]( |$)/);
  await expect(steps().first()).toHaveText("Changed Section space inside");
  await expect(top).toHaveAttribute("aria-label", "Space inside Top: 13 px");

  // The Edit panel shows it, and takes px for a side of its own.
  await panel().getByRole("tab", { name: "Style" }).click();
  const topSizes = panel().getByRole("radiogroup", { name: "Space inside Top" });
  await expect(topSizes.getByRole("radio", { name: "Custom (13 px)" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  // Top, right, bottom, left: the bottom's own px.
  const bottomPx = panel().getByLabel("Size in px").nth(2);
  await bottomPx.fill("21");
  await bottomPx.press("Enter");
  await expect(section).toHaveCSS("padding-bottom", "21px");
  await expect(steps().first()).toHaveText("Changed Section space inside");

  // Simple mode names no px: Custom, on the grip and in the panel, and no px field.
  await chooseFromMenu(app, page, "View", "Use Simple Mode");
  await expect(top).toHaveAttribute("aria-label", "Space inside Top: Custom");
  await expect(topSizes.getByRole("radio", { name: "Custom", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(panel().getByLabel("Size in px")).toHaveCount(0);
  await expect(section).toHaveCSS("padding-top", "13px");
});

test("shows a margin, or a Tablet's side, set in px at once, never without (#1944)", async () => {
  const section = canvas().locator(".site-section").first();
  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await selectSection(page);
  // Set in the Edit panel: what's checked is the canvas, and an outside grip can sit under the
  // section's bar at a CI window's size (#1957). The grip's own px is the test above's.
  await panel().getByRole("tab", { name: "Style" }).click();
  /** Types `size` px in the Space field `name`, recording `property` from Enter until it shows. */
  const typePx = async (name: RegExp, property: string, size: number) => {
    const px = panel().getByRole("textbox", { name }).first();
    await px.fill(String(size));
    await recordUntil(property, `${size}px`);
    await px.press("Enter");
  };

  // A margin: a size from the spacing classes always compiled, then px.
  await panel()
    .getByRole("radiogroup", { name: /^Space outside/ })
    .first()
    .getByRole("radio", { name: "L", exact: true })
    .click();
  await expect(section).toHaveCSS("margin-bottom", "64px");
  await typePx(/^Space outside.*Size in px$/, "margin-bottom", 21);
  await expectOnly(section, "margin-bottom", "64px", "21px");
  await expect(steps().first()).toHaveText("Changed Section space outside");

  // A padding set on Tablet, which Mobile follows, while Desktop keeps its own (F-ED-4): a chain,
  // whose px Desktop's class overrides.
  await deviceView("Tablet").click();
  await expect(panel().getByRole("heading", { name: "Section", exact: true })).toBeVisible();
  await typePx(/^Space inside Top.*Size in px$/, "padding-top", 13);
  await expectOnly(section, "padding-top", "64px", "13px");
  await expect(section).toHaveClass(/(^| )pt-\[13px\] pb-16 lg:py-16( |$)/);
  await expect(steps().first()).toHaveText("Changed Section space inside on Tablet");
});
