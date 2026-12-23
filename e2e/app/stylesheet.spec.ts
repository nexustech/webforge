import type { Page } from "@playwright/test";
import { editor } from "./editor.js";
import { chooseFromMenu } from "./menus.js";
import { expect, test } from "./test.js";

// The Stylesheet panel (CT-8, 6.8): in Advanced mode, the site's custom.css in the bottom drawer,
// shown on the canvas as it's typed, each pause one undo step; Target This Element gives the
// selected element a rule of its own.

/** The Stylesheet panel's text box, in the bottom panel. */
const stylesheet = (page: Page) =>
  editor(page).drawer.getByRole("textbox", { name: "Stylesheet (custom.css)" });

/** The heading's computed `color` on the canvas. */
const headingColour = (page: Page) => () =>
  editor(page)
    .canvas.locator(".site-heading")
    .evaluate((element) => getComputedStyle(element).color);

test("styles the canvas as the stylesheet is typed, and undoes it a pause at a time", async ({
  app,
  page,
}) => {
  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await chooseFromMenu(app, page, "Site", "Stylesheet");
  const colour = headingColour(page);
  const before = await colour();

  await stylesheet(page).click();
  await page.keyboard.type(".site-heading { color: rgb(1, 2, 3); }", { delay: 10 });
  await expect.poll(colour).toBe("rgb(1, 2, 3)");

  await page.keyboard.press("ControlOrMeta+Z");
  await expect.poll(colour).toBe(before);
  await expect(stylesheet(page)).toHaveText("");
});

test("gives the selected element a rule of its own with Target This Element", async ({
  app,
  page,
}) => {
  const { drawer, selectHeading } = editor(page);
  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await chooseFromMenu(app, page, "Site", "Stylesheet");
  await selectHeading();

  await drawer.getByRole("button", { name: "Target This Element" }).click();
  await expect(stylesheet(page)).toBeFocused();
  await page.keyboard.type("color: rgb(4, 5, 6);");

  await expect.poll(headingColour(page)).toBe("rgb(4, 5, 6)");
  await expect(stylesheet(page)).toContainText(".heading {");

  // Each line's number is level with it, not spaced for a larger text size (#1096): within a
  // pixel, as the gutter places its numbers from measured heights, which a fractional display
  // scale leaves a little apart. Spaced for a larger size, they'd drift a pixel or more a line.
  const levels = await drawer.locator(".cm-editor").evaluate((shown) => {
    const tops = (selector: string) =>
      [...shown.querySelectorAll(selector)]
        .map((each) => each.getBoundingClientRect())
        // The gutter's first element is an invisible spacer, with no height.
        .filter((box) => box.height > 0)
        .map((box) => box.top);
    return { lines: tops(".cm-line"), numbers: tops(".cm-lineNumbers .cm-gutterElement") };
  });
  expect(levels.lines.length).toBeGreaterThan(1);
  expect(levels.numbers).toHaveLength(levels.lines.length);
  const apart = levels.numbers.map((top, index) =>
    Math.abs(top - (levels.lines[index] ?? Number.POSITIVE_INFINITY)),
  );
  expect(Math.max(...apart)).toBeLessThanOrEqual(1);
});
