import { type ElectronApplication, expect, type Locator, type Page, test } from "@playwright/test";
import { ACTION_BAR_ACTION, ACTION_BAR_LABEL, SELECTED_COMPONENT } from "@webforge/engine/puck-dom";
import { launchDesktopApp, waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { clickSettled } from "./settled.js";

// A notice's Undo with a modal dialog open (#1528): the dialog's focus trap lets the focus into the
// notices (the focus scope's patch), Alt+T or Tab reaches Undo, Enter undoes, Escape there is the
// notice's and never the dialog's, and the focus comes back to the dialog when the notice goes.

let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  app = await launchDesktopApp();
  page = await app.firstWindow();
  await waitForCanvas(page);
});

test.afterEach(async () => {
  await app.close();
});

const canvas = () => page.frameLocator(".editor__canvas iframe");
const studio = () => page.getByRole("dialog", { name: "Theme Studio" });

/** Whether the focus is on `target`, in the page. */
const focused = (target: Locator) =>
  target.evaluate((element) => element === document.activeElement);

/** Presses Tab until `target` has the focus, at most `tries` times: false if it never does. */
async function tabTo(target: Locator, tries = 6): Promise<boolean> {
  for (let tab = 0; tab < tries; tab++) {
    if (await focused(target)) return true;
    await page.keyboard.press("Tab");
  }
  return focused(target);
}

test("reaches a notice's Undo from Theme Studio by keyboard, and Escape there keeps Theme Studio open", async () => {
  const left = page.getByRole("region", { name: "Left panels" });
  await left.getByRole("tab", { name: "Add" }).click();
  await left.getByRole("button", { name: "Features", exact: true }).click();
  const features = canvas().locator(".site-features").first();
  await expect(features).toBeVisible();

  await chooseFromMenu(app, page, "Site", "Theme Studio…");
  await studio().getByRole("tab", { name: "Components" }).click();
  await studio()
    .getByRole("combobox", { name: "Sections and elements" })
    .selectOption({ value: "Features" });
  const accent = studio()
    .locator('[data-field="lookBackground"]')
    .getByRole("radio", { name: "Accent", exact: true });
  await expect(accent).toBeVisible();
  // Chosen from the keyboard.
  await accent.focus();
  await page.keyboard.press("Space");
  await expect(features).toHaveClass(/bg-secondary!/);
  const notice = page.locator("[data-sonner-toast]", {
    hasText: "Changed every Features on your site (1)",
  });
  const undo = notice.getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();

  // Sonner's Alt+T takes the focus to the notices, past the dialog's trap.
  await page.keyboard.press("Alt+T");
  expect(await tabTo(undo), "Tab reaches the notice's Undo").toBe(true);

  // Escape there is the notice's: Theme Studio stays.
  await page.keyboard.press("Escape");
  await expect(studio()).toBeVisible();
  expect(await tabTo(undo), "the focus is still in the notices").toBe(true);

  await page.keyboard.press("Enter");
  await expect(features).not.toHaveClass(/bg-secondary!/);
  // Theme Studio shows what the undo left, and has the focus again.
  await expect(accent).toHaveAttribute("aria-checked", "false");
  await expect(notice).toHaveCount(0);
  await expect
    .poll(() => studio().evaluate((dialog) => dialog.contains(document.activeElement)))
    .toBe(true);
});

test("reaches a delete's Undo from Settings, opened while its notice shows, and Tabs back into Settings", async () => {
  // A delete's notice, then Settings opened over it within its few seconds.
  await canvas().locator("h1").first().click();
  await expect(canvas().locator(`${SELECTED_COMPONENT} ${ACTION_BAR_LABEL}`)).toHaveText("Heading");
  // Once the bar has taken its place (#1462), as undo-history.spec.ts deletes it.
  await clickSettled(
    canvas()
      .locator(ACTION_BAR_ACTION)
      .and(canvas().getByRole("button", { name: "Delete", exact: true })),
    "Delete",
  );
  const notice = page.locator("[data-sonner-toast]", { hasText: "Deleted Heading" });
  const undo = notice.getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();
  await expect(canvas().locator("h1")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Comma");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(settings).toBeVisible();

  await page.keyboard.press("Alt+T");
  expect(await tabTo(undo), "Tab reaches the notice's Undo").toBe(true);
  // Tab past the notice goes back into Settings, never onto the page behind it.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.activeElement?.closest('[role="dialog"]') !== null ||
          document.activeElement?.closest("[data-sonner-toaster]") !== null,
      ),
    )
    .toBe(true);

  await page.keyboard.press("Alt+T");
  expect(await tabTo(undo), "Alt+T reaches it again").toBe(true);
  await page.keyboard.press("Enter");
  await expect(canvas().locator("h1")).toHaveCount(1);
  // Settings is as it was: open, with the focus back in it.
  await expect(settings).toBeVisible();
  await expect
    .poll(() => settings.evaluate((dialog) => dialog.contains(document.activeElement)))
    .toBe(true);
});
