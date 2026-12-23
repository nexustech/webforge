import type { Locator, Page } from "@playwright/test";
import { settled } from "./settled.js";
import { expect, test } from "./test.js";

// Settings keeps one height whichever section is shown (#1409): it no longer jumps as a short
// section and a long one take turns. Its side nav and its buttons stay put, and only the section's
// fields scroll, in a short window too. The dialog never scrolls itself beside them (#1437). The
// test's app is the fixture's (test.ts), launched for it and closed after it.

/** Settings, in `page`. */
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings", exact: true });
/** Settings' section shown, in `page`. */
const section = (page: Page) => settings(page).locator('[data-slot="form-section"]');

/** `locator`'s box, once the dialog has finished opening. */
async function box(locator: Locator): Promise<{ top: number; bottom: number; height: number }> {
  await settled(locator, "the measured box", { at: false });
  return locator.evaluate((element) => {
    const { top, bottom, height } = element.getBoundingClientRect();
    return { top, bottom, height };
  });
}

/**
 * How far the dialog itself scrolls in `page`: none, when only its section's fields do (#1437). A
 * picture field's hidden inputs used to stretch it from below its edge.
 */
const ownScroll = (page: Page) =>
  settings(page).evaluate((element) => element.scrollHeight - element.clientHeight);

/** Shows `name`'s section in `page`, and checks the dialog is still `height` tall. */
async function expectSameHeight(page: Page, name: string, height: number): Promise<void> {
  await settings(page).getByRole("tab", { name, exact: true }).click();
  await expect(settings(page).getByRole("tab", { name, exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect((await box(settings(page))).height, `Settings on ${name}`).toBeCloseTo(height, 0);
}

test("Settings is one height on every section, its nav and buttons fixed (#1409)", async ({
  app,
  page,
}) => {
  await page.keyboard.press("ControlOrMeta+Comma");
  const { height } = await box(settings(page));
  for (const name of ["Updates", "Devices", "General", "Interface"]) {
    await expectSameHeight(page, name, height);
    expect(await ownScroll(page), `Settings scrolls itself on ${name}`).toBe(0);
  }

  // The shortest window (MIN_WINDOW_SIZE): no taller than it allows, and General's fields scroll,
  // not the dialog.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600),
  );
  await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(600);
  const short = await box(settings(page));
  expect(short.height).toBeLessThan(height);
  expect(short.height).toBeLessThanOrEqual(600 - 32);
  await expectSameHeight(page, "Updates", short.height);
  await expectSameHeight(page, "General", short.height);
  expect(await ownScroll(page), "Settings scrolls itself on General").toBe(0);

  const nav = settings(page).getByRole("navigation");
  const cancel = settings(page).getByRole("button", { name: "Cancel" });
  const before = { nav: await box(nav), cancel: await box(cancel) };
  expect(before.cancel.bottom).toBeLessThanOrEqual(short.bottom);
  await expect
    .poll(() => section(page).evaluate((element) => element.scrollHeight > element.clientHeight))
    .toBe(true);
  await section(page).evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect
    .poll(() => section(page).evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  expect((await box(nav)).top).toBeCloseTo(before.nav.top, 0);
  expect((await box(cancel)).top).toBeCloseTo(before.cancel.top, 0);
  // The dialog itself doesn't scroll.
  expect(await settings(page).evaluate((element) => element.scrollTop)).toBe(0);
});
