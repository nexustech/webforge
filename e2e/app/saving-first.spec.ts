import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { UNTIL_SAVED } from "./budget.js";
import { chooseColour } from "./colour-picker.js";
import { launchDesktopApp, waitForCanvas } from "./launch.js";

// A change that waits while Version History saves a version first (4.6, #1949): the first change
// of an opening that asks nothing. Its control is off with its reason from the first moment, and
// shows it's busy after a second (UI rules §3, §8.1). Each version's save is slowed here, 2.5 s,
// as on a busy computer.

let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  app = await launchDesktopApp({ env: { WEBFORGE_E2E_SLOW_VERSION_SAVE: "2500" } });
  page = await app.firstWindow();
  await waitForCanvas(page);
});

test.afterEach(async () => {
  await app.close();
});

const panel = () => page.getByRole("region", { name: "Right panels" });

test("Add to Your Colours says it waits for a version, then adds the colour (#1949)", async () => {
  await page
    .getByRole("region", { name: "Left panels" })
    .getByRole("tree", { name: "Layers" })
    .getByRole("treeitem", { name: /^Heading/ })
    .first()
    .click();
  await panel().getByRole("tab", { name: "Style" }).click();
  const colour = panel().locator('[data-field="color"]');
  await colour.getByRole("radio", { name: "Another colour…" }).click();
  await chooseColour(page, colour.getByRole("button", { name: "Another colour" }), "#c0392b");
  await colour.getByRole("button", { name: "Add to Your Colours…" }).click();
  await colour.getByRole("textbox", { name: "Name" }).fill("Brick");
  const add = colour.getByRole("button", { name: "Add to Your Colours", exact: true });
  await add.click();

  // Off, saying why, from the first moment.
  await expect(add).toHaveAttribute("aria-disabled", "true");
  await expect(add).toHaveAccessibleDescription("Saving a version first.");
  // Busy beside it after a second, while the version is still saving.
  await expect(colour.getByText("Saving a version first…")).toBeVisible();
  // Then the colour is added, and the note has gone.
  await expect(colour.getByRole("radio", { name: "Brick" })).toBeChecked(UNTIL_SAVED);
  await expect(colour.getByText("Saving a version first…")).toHaveCount(0);
});

test("the Theme panel says it waits for a version beside its heading, with no field moving (#1949)", async () => {
  await panel().getByRole("tab", { name: "Theme", exact: true }).click();
  await expect(panel().getByRole("heading", { name: "Theme: Light" })).toBeVisible();
  const accent = panel().locator('[data-field="color.secondary"]');
  const top = async () => (await accent.boundingBox())?.y;
  const before = await top();
  expect(before).toBeDefined();
  // The Brand colour, typed in the picker: the opening's first change, which waits for a version.
  await panel()
    .locator('[data-field="color.primary"]')
    .getByRole("button", { name: "Brand" })
    .click();
  const code = page.getByRole("dialog", { name: "Colour picker" }).getByRole("textbox", {
    name: "Hex code",
  });
  await code.fill("#3060a0");
  await code.press("Enter");
  // Chosen as the picker closes with Done.
  await page
    .getByRole("dialog", { name: "Colour picker" })
    .getByRole("button", { name: "Done", exact: true })
    .click();
  const note = panel().getByText("Saving a version first…");
  await expect(note).toBeVisible();
  // Beside the heading, so the fields under the pointer stay where they were.
  expect(await top()).toBe(before);
  await expect(panel().getByRole("heading", { name: "Theme: Light (yours)" })).toBeVisible(
    UNTIL_SAVED,
  );
  await expect(note).toHaveCount(0);
  expect(await top()).toBe(before);
});
