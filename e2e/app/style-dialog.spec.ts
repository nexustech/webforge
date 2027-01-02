import type { Page } from "@playwright/test";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { chooseFromMenu } from "./menus.js";
import { expect, test } from "./test.js";

// Style this ‹kind›… (3.13a, CT-2): from the Style tab, a change shows on the canvas at once and
// becomes one labelled undo step on Apply; Cancel takes it back.

// The fixture's window (test.ts), which the helpers below use.
let page: Page;

test.beforeEach(({ page: window }) => {
  page = window;
});

const canvas = () => editor(page).canvas;
const left = () => editor(page).left;
const panel = () => editor(page).right;
const steps = () => editor(page).undoSteps;
const dialog = () => page.getByRole("dialog", { name: "Style this Hero" });

/** Adds a Hero, which is selected, and opens Style this Hero… from the Style tab. */
async function styleNewHero() {
  await left().getByRole("tab", { name: "Add" }).click();
  await left().getByRole("button", { name: "Hero", exact: true }).click();
  await expect(canvas().locator(".site-hero h1")).toBeVisible();
  await panel().getByRole("tab", { name: "Style" }).click();
  await panel().getByRole("button", { name: "Style This Hero…" }).click();
  await expect(dialog()).toBeVisible();
}

test("styles a Hero in the dialog, live on the canvas, as one step on Apply (3.13a)", async () => {
  const title = canvas().locator(".site-hero h1");
  await styleNewHero();
  // The Hero drawn on its own on each device, in a frame of its width: the app lets it draw.
  for (const device of ["Desktop", "Mobile"]) {
    await expect(dialog().getByText(device, { exact: true })).toBeVisible();
    await expect(
      dialog().frameLocator(`iframe[title="${device}"]`).locator(".site-hero h1"),
    ).toBeVisible();
  }

  await dialog().getByRole("switch", { name: "Underline" }).click();
  // On the canvas at once, while the dialog is open.
  await expect(title).toHaveClass(/(^| )underline!( |$)/);
  // Undone and made again there, with the switch focused (#3262).
  await page.keyboard.press("ControlOrMeta+z");
  await expect(title).not.toHaveClass(/underline!/);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(title).toHaveClass(/(^| )underline!( |$)/);
  // Where it applies, on one line until Change opens the choices (H3).
  await dialog().getByRole("button", { name: "Change" }).click();
  // Chosen with the pointer, even as it was: the choices close again.
  await dialog()
    .getByRole("radio", { name: /^This Hero only/ })
    .click();
  await expect(dialog().getByText("Applies to: This Hero only")).toBeVisible();
  await dialog().getByRole("button", { name: "Apply" }).click();

  await expect(dialog()).toBeHidden();
  await left().getByRole("tab", { name: "Undo History" }).click();
  await expect(steps().first()).toHaveText("Styled Hero");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(title).not.toHaveClass(/underline!/);
});

test("takes the dialog's changes back on Cancel (3.13a)", async () => {
  const title = canvas().locator(".site-hero h1");
  await styleNewHero();

  await dialog().getByRole("switch", { name: "Underline" }).click();
  await expect(title).toHaveClass(/(^| )underline!( |$)/);
  await dialog().getByRole("button", { name: "Cancel" }).click();

  await expect(dialog()).toBeHidden();
  await expect(title).not.toHaveClass(/underline!/);
});

test("shows Contact buttons with the site's details, or sample ones it says are samples (#1772)", async ({
  app,
}) => {
  // Desktop and Mobile side by side: the line shows once for both (#1785).
  await sizeWindow(app, page, { width: 1366, height: 768 });
  await left().getByRole("tab", { name: "Add" }).click();
  await left().getByRole("button", { name: "Contact buttons", exact: true }).click();
  await panel().getByRole("tab", { name: "Style" }).click();
  const open = panel().getByRole("button", { name: /^Style This .*…$/ });
  const styleThis = page.getByRole("dialog", { name: /^Style this Contact buttons$/i });
  const desktop = styleThis.getByRole("region", { name: "Preview on Desktop" });
  const buttons = () =>
    desktop.frameLocator('iframe[title="Desktop"]').locator(".site-contact-button");
  // Each sample named, once under the previews (#1785).
  const sampleLine = styleThis.getByText(
    "Sample phone number and email address: add yours in Site Settings › Contact & hours",
  );

  // A new site has no contact details: the Add panel's samples, said to be samples, never an
  // empty box.
  await open.click();
  await expect(buttons()).toHaveCount(2);
  await expect(buttons().first()).toHaveAttribute("href", /^tel:/);
  await expect(styleThis.getByRole("region", { name: "Preview on Mobile" })).toBeVisible();
  await expect(sampleLine).toHaveCount(1);
  await expect(sampleLine).toBeVisible();
  await styleThis.getByRole("button", { name: "Cancel" }).click();
  await expect(styleThis).toBeHidden();

  await chooseFromMenu(app, page, "Site", "Site Settings…");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("tab", { name: "Contact & hours" }).click();
  await settings.getByLabel("Phone number").fill("+44 1234 567890");
  await settings.getByLabel("Email address").fill("rosa@bakery.test");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings).toHaveCount(0);

  // The site's own, as the page shows them, and no word of samples.
  await open.click();
  await expect(buttons().first()).toHaveAttribute("href", "tel:+441234567890");
  await expect(buttons().last()).toHaveAttribute("href", "mailto:rosa@bakery.test");
  await expect(sampleLine).toBeHidden();
});

test("says why Contact buttons with none turned on have no preview, in its place (#1785)", async () => {
  await left().getByRole("tab", { name: "Add" }).click();
  await left().getByRole("button", { name: "Contact buttons", exact: true }).click();
  // Its buttons are turned on and off in the Style tab's Options, beside Style This.
  await panel().getByRole("tab", { name: "Style" }).click();
  for (const name of ["Call button", "Email button"]) {
    await panel().getByRole("switch", { name }).click();
  }
  // The canvas says it too, in the same words: one string for one message.
  const why = "Turn on Call, WhatsApp or Email in Style › Options";
  await expect(canvas().getByText(why)).toBeVisible();
  await panel()
    .getByRole("button", { name: /^Style This .*…$/ })
    .click();
  const styleThis = page.getByRole("dialog", { name: /^Style this Contact buttons$/i });

  // No picture, never an empty box: why, once, outside any preview.
  await expect(styleThis.getByText(why)).toHaveCount(1);
  await expect(styleThis.locator("iframe")).toHaveCount(0);
});
