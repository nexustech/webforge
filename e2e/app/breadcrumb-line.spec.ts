import { type ElectronApplication, expect, type Locator, type Page, test } from "@playwright/test";
import { openBothColumns, sizeWindow } from "./fits.js";
import { launchDesktopApp, waitForCanvas } from "./launch.js";

// The breadcrumb line holds the selected element's own toolbar at its end (UI5b, #1458): no empty
// band between the canvas toolbar and the crumbs, the canvas never moving as a toolbar comes and
// goes, and each toolbar fitting the one line, however small the window (#1577).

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

const canvasToolbar = () => page.getByRole("toolbar", { name: "Canvas" });
const crumbs = () => page.getByRole("navigation", { name: "Where the selection is" });
const elementToolbar = () => page.getByRole("toolbar", { name: "Selected element" });
const left = () => page.getByRole("region", { name: "Left panels" });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("not shown");
  return box;
}

/** Adds `element` from the Add panel's Elements, which selects it. */
async function add(element: string) {
  await left().getByRole("tab", { name: "Add", exact: true }).click();
  await left().getByRole("tab", { name: "Elements", exact: true }).click();
  await left().getByRole("button", { name: element, exact: true }).click();
  await expect(elementToolbar()).toBeVisible();
}

/** Whether the selected element's toolbar sits whole in the breadcrumb line, on one row. */
async function expectFitsTheLine() {
  const line = await boxOf(crumbs().locator(".."));
  const toolbar = await boxOf(elementToolbar());
  expect(toolbar.y).toBeGreaterThanOrEqual(line.y - 1);
  expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(line.y + line.height + 1);
  expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(line.x + line.width + 1);
  // Nothing cut off inside it, nor wrapped onto a second row. A name for a screen reader only
  // is a pixel wide, cut off on purpose.
  const cut = await elementToolbar().evaluate((root) =>
    [root, ...root.querySelectorAll<HTMLElement>("*")]
      .filter(
        (each) =>
          each.clientWidth > 1 &&
          ["hidden", "clip"].includes(getComputedStyle(each).overflowX) &&
          each.scrollWidth > each.clientWidth + 1,
      )
      .map((each) => `${each.tagName} ${each.textContent?.slice(0, 40)}`),
  );
  expect(cut, "cut off in the toolbar").toEqual([]);
}

test("has no band between the canvas toolbar and the crumbs, and the canvas keeps still (#1458)", async () => {
  const canvas = page.locator(".editor__canvas");
  // Nothing selected: the crumbs straight under the canvas toolbar.
  const toolbar = await boxOf(canvasToolbar());
  const line = await boxOf(crumbs().locator(".."));
  expect(Math.abs(line.y - (toolbar.y + toolbar.height))).toBeLessThanOrEqual(1);
  await expect(elementToolbar()).toHaveCount(0);
  const before = await boxOf(canvas);

  // A Heading selected: its toolbar on the line, the canvas where it was.
  await add("Heading");
  expect((await boxOf(canvas)).y).toBe(before.y);
  expect((await boxOf(crumbs().locator(".."))).y).toBe(line.y);
});

test("fits each element's toolbar on the line in the smallest window (#1458, #1577)", async () => {
  await sizeWindow(app, page, { width: 960, height: 600 });
  await openBothColumns(page);

  for (const element of ["Heading", "List", "Columns"]) {
    await add(element);
    await expectFitsTheLine();
  }
  // The Header's, in the Mobile view, and the Footer's: selected in Layers. Not by their crumb,
  // which a long trail may fold into "…".
  await canvasToolbar().getByRole("radio", { name: "Mobile" }).click();
  await left().getByRole("tab", { name: "Layers", exact: true }).click();
  for (const region of ["Header", "Footer"]) {
    await left()
      .getByRole("tree", { name: "Layers" })
      .getByRole("treeitem", { name: new RegExp(region) })
      .first()
      .click();
    // Its own toolbar, with a control in it.
    await expect(elementToolbar().getByRole("button").first()).toBeVisible();
    await expectFitsTheLine();
  }
});
