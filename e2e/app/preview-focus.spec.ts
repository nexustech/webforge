import type { Locator, Page } from "@playwright/test";
import { editor } from "./editor.js";
import { chooseFromMenu } from "./menus.js";
import { tabUntil } from "./tab-until.js";
import { expect, test } from "./test.js";
import { windowAxe } from "./window-axe.js";

// The previews drawn for looking at, not using (#1507): the item previews of Style This… and
// Theme Studio, in iframes, and the Add panel's section previews, in shadow roots. The keyboard
// passes them by, Shift+Tab comes back, and nothing focusable is hidden from screen readers.

/**
 * Where `page`'s focus is, if it's somewhere a preview put it: in an iframe, a shadow root or
 * aria-hidden.
 */
const inPreview = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    if (active === null) return null;
    if (active instanceof HTMLIFrameElement) return `an iframe (${active.title})`;
    if (active.shadowRoot?.activeElement) return "a shadow root";
    if (active.closest('[aria-hidden="true"]') !== null) return "something aria-hidden";
    return null;
  });

/** No focusable element under aria-hidden in `page`'s window (axe's aria-hidden-focus). */
async function expectNothingFocusableHidden(page: Page, where: string): Promise<void> {
  const found = (await windowAxe(page)).filter((each) => each.id === "aria-hidden-focus");
  expect(found, `${where}: focusable but hidden from screen readers`).toEqual([]);
}

/**
 * Tabs from the last control of `settings` past the preview to `dialog`'s Close, never into the
 * preview and never out of the dialog, then Shift+Tab back into the settings. However many stops
 * lie between: the preview's scroll area takes one only while it scrolls. Back into the settings,
 * not onto that control, which may be one of a group of buttons the arrow keys move along.
 */
async function expectTabPastPreview(
  page: Page,
  dialog: Locator,
  settings: Locator,
  where: string,
): Promise<void> {
  await test.step(where, async () => {
    await settings.locator("input, select, button, textarea").last().focus();
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    await tabUntil(page, close, { within: dialog, never: () => inPreview(page) });
    await tabUntil(page, settings, {
      back: true,
      within: dialog,
      never: () => inPreview(page),
    });
  });
}

/**
 * At a person's pace, Tab from the Appearance group's first button, `named` (Copy, or Reset where
 * nothing can be pasted), its tooltip open, goes on to the group's next control, not back to `dialog` itself: the tooltip's description, removed as it
 * closed mid-Tab, once threw the focus to the dialog, and Tab then went round its top for good
 * (#1672).
 */
async function expectTabPastTooltip(
  page: Page,
  dialog: Locator,
  named: string,
  where: string,
): Promise<void> {
  await test.step(`${where}: Tab past a tooltip`, async () => {
    const first = dialog.getByRole("button", { name: named });
    await dialog.getByRole("button", { name: "Appearance", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(first).toBeFocused();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => document.activeElement?.getAttribute("role") ?? null);
    expect(at, `Tab from ${named} went to the dialog itself`).not.toBe("dialog");
    await expect(first).not.toBeFocused();
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  });
}

test("Style This… and Theme Studio's previews are passed by the keyboard (#1507)", async ({
  app,
  page,
}) => {
  const { left, right } = editor(page);
  await left.getByRole("tab", { name: "Add" }).click();
  await left.getByRole("button", { name: "Hero", exact: true }).click();
  await right.getByRole("tab", { name: "Style" }).click();
  await right.getByRole("button", { name: "Style This Hero…" }).click();
  const style = page.getByRole("dialog", { name: "Style this Hero" });
  await expectTabPastTooltip(page, style, "Copy Appearance", "Style this Hero");
  // Past the preview's resize handle and its scroll area to the bar at the bottom, and back.
  await expectTabPastPreview(page, style, style.getByRole("tabpanel").first(), "Style this Hero");
  await expectNothingFocusableHidden(page, "Style this Hero");
  await page.keyboard.press("Escape");
  await expect(style).toHaveCount(0);

  await chooseFromMenu(app, page, "Site", "Theme Studio…");
  const studio = page.getByRole("dialog", { name: "Theme Studio" });
  await studio.getByRole("tab", { name: "Sections and elements" }).click();
  // Its Reset is on once something in the group has changed.
  await studio
    .locator("[data-field-group]")
    .filter({ has: page.getByRole("button", { name: "Appearance", exact: true }) })
    .getByRole("combobox")
    .first()
    .selectOption({ index: 1 });
  await expectTabPastTooltip(
    page,
    studio,
    "Reset Appearance",
    "Theme Studio, Sections and elements",
  );
  await expectTabPastPreview(
    page,
    studio,
    studio.getByRole("tabpanel").first(),
    "Theme Studio, Sections and elements",
  );
  await expectNothingFocusableHidden(page, "Theme Studio, Sections and elements");
});

test("the Add panel's section previews are passed by the keyboard (#1507)", async ({ page }) => {
  const { left } = editor(page);
  await left.getByRole("tab", { name: "Add" }).click();
  await expectNothingFocusableHidden(page, "the Add panel");
  // From one section's card to the next ones, never into a preview drawn on a card.
  await left.getByRole("button", { name: "Hero", exact: true }).focus();
  await tabUntil(page, left.getByRole("button", { name: "Map", exact: true }), {
    within: left,
    never: () => inPreview(page),
  });
});
