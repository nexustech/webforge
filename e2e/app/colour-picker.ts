import { expect, type Locator, type Page } from "@playwright/test";
import { expectGone } from "./gone.js";

/**
 * Chooses `hex` with Webforge's colour picker (5.26) whose swatch is `swatch`, as a person types a
 * brand colour's code: opens it, types the code in its hex box, and closes it with **Done**, which
 * chooses the colour once.
 *
 * It waits for the picker to show the code before it closes (#1581, #1628): the hex box holds the
 * typed code from the start, so its value says nothing about whether Enter has been taken. And it
 * closes with Done, a button inside the picker, not a second click on the swatch, which only
 * closes it when Radix tells that click from one outside the picker. On Windows CI the swatch's
 * second click sometimes left the picker open.
 */
export async function chooseColour(page: Page, swatch: Locator, hex: string): Promise<void> {
  await swatch.click();
  const picker = page.getByRole("dialog", { name: "Colour picker" });
  const code = picker.getByRole("textbox", { name: "Hex code" });
  await code.fill(hex);
  await code.press("Enter");
  await expect(code).toHaveValue(hex);
  // Taken: the swatch shows the colour (#1581).
  await expectSwatchShows(swatch, hex);
  await picker.getByRole("button", { name: "Done", exact: true }).click();
  // On Windows CI the closed picker stayed in the page past 5 s twice (#1671): this says why next
  // time it does.
  await expectGone(picker, "The Colour picker");
}

/**
 * Waits until the colour picker's `swatch` shows `code`, a `#rrggbb`: its fill, which the picker
 * sets from the colour it has taken. Not its screen-reader description, which says no code in
 * Simple mode (#1738).
 */
export async function expectSwatchShows(
  swatch: Locator,
  code: string,
  options?: { readonly timeout?: number },
): Promise<void> {
  await expect(swatch.locator("[data-swatch]")).toHaveAttribute(
    "style",
    new RegExp(`--swatch:\\s*${code}\\b`, "i"),
    options,
  );
}
