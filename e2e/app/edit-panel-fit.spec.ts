import { join } from "node:path";
import { openBothColumns, scrollingSideways } from "./fits.js";
import { APP_START_TIMEOUT_MS, waitForCanvas } from "./launch.js";
import { LEFT_PANELS, RIGHT_PANELS } from "./selectors.js";
import { stubFileDialogs } from "./sites.js";
import { createFromTemplate, TEMPLATES } from "./templates.js";
import { expect, test } from "./test.js";

// The Edit panel fits its fields at the default layout's width (#1007): at 1440, 1024 and 960 px,
// no tab of it scrolls sideways for anything on the Café / Restaurant template's home page. At
// 240 px a Hero's fields needed 278, and two colours to a row cut their names to "Sur…".

// The fixture's app (test.ts), launched for each test without a site, and closed after it.
test.use({ launch: { site: false } });

/** The test's own folder, where it saves the new site. */
let dir: string;

// Every item, at three widths, in two tabs: several hundred selections. Set before the fixture's
// launch, which then adds its own time, as a test's own setTimeout after the launch wouldn't.
test.describe.configure({ timeout: 600_000 });

test.beforeEach(({ folder }) => {
  // The fixture's folder (test.ts), removed once the app has closed (#2342).
  dir = folder;
});

/** The scrolling parts of the right column wider than they are: what scrolls sideways. */
test("fits the Edit panel to the default width, for everything on the Café's home page", async ({
  app,
  page,
}) => {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(dir, "Café.wforge"));
  await createFromTemplate(page, TEMPLATES[0]);
  await waitForCanvas(page);

  const right = page.getByRole("region", { name: RIGHT_PANELS });
  const tree = page.getByRole("region", { name: LEFT_PANELS }).getByRole("tree", {
    name: "Layers",
  });
  let checked = 0;
  let items = 0;
  for (const width of [1440, 1024, 960]) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setContentSize(size, 900),
      width,
    );
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
    await openBothColumns(page);
    // Every element, not only the sections: their rows open.
    await page
      .getByRole("region", { name: LEFT_PANELS })
      .getByRole("button", { name: "Expand all" })
      .click();
    const rows = tree.getByRole("treeitem");
    for (let index = 0; index < (await rows.count()); index += 1) {
      const item = rows.nth(index);
      const name = (await item.innerText()).split("\n")[0] ?? "";
      await item.click();
      items += 1;
      for (const tab of ["Content", "Style"]) {
        const tabButton = right.getByRole("tab", { name: tab, exact: true });
        if ((await tabButton.count()) === 0) continue;
        await tabButton.click();
        expect(
          await scrollingSideways(page.getByRole("region", { name: RIGHT_PANELS })),
          `${name}, ${tab}, at ${width} px`,
        ).toEqual([]);
        checked += 1;
      }
    }
  }
  // Every item of the page, in each tab it has: not a run that found nothing to check. An item with
  // no style of its own has no Style tab (#1824), so there are more tabs than items, not twice as
  // many.
  console.log(`[fit] ${items} items, ${checked} tabs checked`);
  expect(items).toBeGreaterThan(40);
  expect(checked).toBeGreaterThan(items);
});
