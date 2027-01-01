import { type ElectronApplication, expect, type Locator, type Page } from "@playwright/test";
import { cutSelects, cutText } from "./cut-text.js";
import { narrowestColumn, openBothColumns, scrollingSideways, sizeWindow } from "./fits.js";

// An element's settings in the narrowest Edit panel, where a label or a choice is cut first (#1719).

/** The window sizes to check them at. */
export const NARROWEST_SIZES = [
  { name: "960 × 600", width: 960, height: 600, zoom: 1 },
  { name: "1366 × 768 at 125% text", width: 1366, height: 768, zoom: 1.25 },
] as const;

/** Makes the window `size`, with both columns open and the right one as narrow as it goes. */
export async function narrowestEditPanel(
  app: ElectronApplication,
  page: Page,
  size: (typeof NARROWEST_SIZES)[number],
): Promise<void> {
  await sizeWindow(app, page, size);
  await openBothColumns(page);
  await narrowestColumn(page, "right");
}

/** Checks that no label or chosen option of `panel`'s settings is cut, and that none scrolls. */
export async function expectSettingsWhole(panel: Locator, name: string): Promise<void> {
  const labels = await cutText(panel, "[data-field-label]");
  expect(labels.checked, name).toBeGreaterThan(3);
  expect(labels.cut, name).toEqual([]);
  expect((await cutSelects(panel)).cut, name).toEqual([]);
  expect(await scrollingSideways(panel), name).toEqual([]);
}
