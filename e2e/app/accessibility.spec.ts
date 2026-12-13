import type { Page } from "@playwright/test";
import { editor } from "./editor.js";
// The names, not editor(page)'s locators: this compares the focused region's name (#2441).
import { LEFT_PANELS, RIGHT_PANELS } from "./selectors.js";
import { expect, test } from "./test.js";
import { windowAxe } from "./window-axe.js";

// The editor accessibility pass (5.5): the window's own controls pass axe (WCAG 2.1 A and AA), and
// the core flows work from the keyboard alone: moving between the window's parts (F6), selecting
// and editing on the page, the Edit panel, adding a section, Undo, and the main dialogs.

/** Where the focus is: its role and name, enough to tell the parts apart. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    const region = element?.closest("[data-region]");
    return {
      tag: element?.tagName.toLowerCase() ?? "",
      region: region?.getAttribute("aria-label") ?? region?.tagName.toLowerCase() ?? "",
    };
  });

const editPanelHeading = (page: Page) => editor(page).right.getByRole("heading").first();

test.describe(() => {
  // On the start screen first, then started again with a new, empty site.
  test.use({ launch: { site: false } });

  test("the start screen, the editor and its main dialogs pass axe", async ({
    page: start,
    relaunch,
  }) => {
    await start
      .getByRole("button", { name: /Start a Site/ })
      .first()
      .waitFor();
    expect(await windowAxe(start)).toEqual([]);

    // On new user data, as a first run's editor: nothing the start screen kept carries over.
    const { page } = await relaunch({ site: true, freshUserData: true });
    expect(await windowAxe(page)).toEqual([]);
    // A new site has no web address yet, so Export asks for one first.
    for (const [role, name, open] of [
      ["dialog", "Settings", () => page.keyboard.press("ControlOrMeta+,")],
      [
        "alertdialog",
        "Add your site's web address?",
        () => page.getByRole("banner").getByRole("button", { name: "Export", exact: true }).click(),
      ],
      [
        "dialog",
        "Publish",
        () =>
          page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click(),
      ],
      ["dialog", "Commands", () => page.getByRole("button", { name: /^Search commands/ }).click()],
    ] as const) {
      await open();
      const dialog = page.getByRole(role, { name });
      await expect(dialog).toBeVisible();
      expect(await windowAxe(page), name).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
  });
});

test("the core flows work from the keyboard alone", async ({ page }) => {
  const { canvas } = editor(page);

  // F6 goes from part to part: the title bar, the left panels, the page, the bottom panel (its bar
  // while it's collapsed, #1412), the right panels.
  await page.keyboard.press("F6");
  expect(await focused(page)).toMatchObject({ region: "header" });
  await page.keyboard.press("F6");
  expect(await focused(page)).toMatchObject({ region: LEFT_PANELS });
  await page.keyboard.press("F6");
  expect(await focused(page)).toMatchObject({ tag: "iframe", region: "Page" });

  // On the page, the arrows select, Enter edits the text, Esc stops; Ctrl+Z takes it back.
  await page.keyboard.press("ArrowDown");
  await expect(editPanelHeading(page)).toHaveText("Header");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(editPanelHeading(page)).toHaveText("Heading");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Typed from the keyboard ");
  await page.keyboard.press("Escape");
  await expect(canvas.getByText(/Typed from the keyboard/)).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(canvas.getByText(/Typed from the keyboard/)).toHaveCount(0);

  // The bottom panel's bar, then the Edit panel: Tab reaches its options.
  await page.keyboard.press("F6");
  expect(await focused(page)).toMatchObject({ region: "Bottom panel, collapsed" });
  await page.keyboard.press("F6");
  expect(await focused(page)).toMatchObject({ region: RIGHT_PANELS });
  await page.keyboard.press("Tab");
  expect((await focused(page)).region).toBe(RIGHT_PANELS);

  // Back to the left panels, where the Add panel adds a section with Enter.
  for (const region of ["Bottom panel, collapsed", "Page", LEFT_PANELS]) {
    await page.keyboard.press("Shift+F6");
    expect(await focused(page)).toMatchObject({ region });
  }
  const before = await canvas.locator("section").count();
  const add = editor(page).left.getByRole("button", {
    name: /^Hero/,
  });
  await add.focus();
  await page.keyboard.press("Enter");
  await expect(canvas.locator("section")).toHaveCount(before + 1);

  // A dialog from its shortcut, worked and closed from the keyboard, gives the focus back.
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  expect((await focused(page)).region).toBe(LEFT_PANELS);
});
