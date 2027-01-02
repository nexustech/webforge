import type { Page } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { editor } from "./editor.js";
import { chooseFromMenu, menuBarItems } from "./menus.js";
import { pressForReal } from "./real-keys.js";
import { expect, test } from "./test.js";

// The code editor in Custom Code's HTML and in Settings' Custom Code (#1223): typed in the Edit panel,
// it shows on the page, each pause one undo step; larger in a dialog, and in Settings, nothing
// changes until it's saved, and Undo is the editor's own.

test.use({
  siteFile: {
    name: "Bakery",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content.push(testNode("CustomCode", "promo", { code: '<p class="promo">Sale</p>' }));
    },
  },
});

/** Turns Advanced mode on and selects the Custom Code: its editor in the Edit panel, drawn. */
async function codeInPanel(app: Parameters<typeof chooseFromMenu>[0], page: Page) {
  const { canvas, right, layersRow } = editor(page);
  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await (await layersRow(/^Custom Code/)).click();
  await expect(right.locator(".cm-editor")).toBeVisible();
  return { html: right.getByRole("textbox", { name: "HTML" }), promo: canvas.locator(".promo") };
}

test("shows Custom Code's HTML on the page as it's typed, and undoes it", async ({ app, page }) => {
  const { html, promo } = await codeInPanel(app, page);
  const { left, right, undoSteps } = editor(page);
  await expect(html).toHaveText('<p class="promo">Sale</p>');

  // Between "Sale" and the tag that closes it.
  await html.click();
  await page.keyboard.press("ControlOrMeta+End");
  for (const _ of "</p>") await page.keyboard.press("ArrowLeft");
  await page.keyboard.type(" on today", { delay: 10 });
  await expect(promo).toHaveText("Sale on today");
  await page.keyboard.press("ControlOrMeta+Z");
  await expect(promo).toHaveText("Sale");
  await expect(html).toHaveText('<p class="promo">Sale</p>');
  await expect(html).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Shift+Z");
  await expect(promo).toHaveText("Sale on today");

  // Suggestions in the panel show whole, and Escape closes them alone: the element stays selected.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("<se", { delay: 10 });
  const suggestions = page.getByRole("listbox", { name: /completions/i });
  await expect(suggestions).toBeVisible();
  await expect(suggestions).toBeInViewport({ ratio: 1 });
  const row = await suggestions.getByRole("option").first().boundingBox();
  expect(row?.height).toBeGreaterThanOrEqual(24);
  await page.keyboard.press("Escape");
  await expect(suggestions).toHaveCount(0);
  await expect(html).toBeFocused();
  for (const _ of "<se") await page.keyboard.press("Backspace");

  // A tag left open is marked, and written under the box, once its line is left.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  // At once, as pasted: typed, the editor closes it by itself.
  await page.keyboard.insertText("<div>");
  const problem = right.getByText(
    "Line 2: This <div> isn't closed in this code, or is closed in the wrong place.",
  );
  await page.keyboard.press("Tab");
  await expect(html).not.toBeFocused();
  await expect(problem).toBeVisible();
  await left.getByRole("tab", { name: "Undo History" }).click();
  await expect(undoSteps.first()).toHaveText("Changed Custom Code HTML");
});

test("edits it larger: Esc closes its suggestions first, and Save is one step", async ({
  app,
  page,
}) => {
  const { html, promo } = await codeInPanel(app, page);
  await editor(page).right.getByRole("button", { name: "Open in a Larger Editor…" }).click();
  const dialog = page.getByRole("dialog", { name: "Custom Code: HTML" });
  const larger = dialog.getByRole("textbox", { name: "HTML" });
  await expect(dialog.locator(".cm-editor")).toBeVisible();

  await larger.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("<b", { delay: 10 });
  const suggestions = dialog.getByRole("listbox");
  await expect(suggestions).toBeVisible();
  // All of it inside the window, to choose from.
  await expect(suggestions).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(suggestions).toHaveCount(0);
  await expect(dialog).toBeVisible();

  // Undo is the editor's own here, and the page waits for Save.
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("nothing", { delay: 10 });
  await page.keyboard.press("ControlOrMeta+Z");
  await expect(larger).not.toHaveText("nothing");
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText('<p class="promo">New</p>');
  await expect(promo).toHaveText("Sale");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(promo).toHaveText("New");
  await expect(html).toHaveText('<p class="promo">New</p>');
  await page.keyboard.press("ControlOrMeta+Z");
  await expect(promo).toHaveText("Sale");
});

test("the menu bar's Undo and Redo, and their keys, are the larger editor's on a Mac (#3263)", async ({
  app,
  page,
}) => {
  test.skip(process.platform !== "darwin", "The menus are in the menu bar on macOS only");
  test.skip(process.env.CI === undefined, "macOS asks a person to allow the key presses");
  const { promo } = await codeInPanel(app, page);
  await editor(page).right.getByRole("button", { name: "Open in a Larger Editor…" }).click();
  const dialog = page.getByRole("dialog", { name: "Custom Code: HTML" });
  const larger = dialog.getByRole("textbox", { name: "HTML" });
  const first = '<p class="promo">Sale</p>';
  await expect(larger).toHaveText(first);
  await larger.click();
  await page.keyboard.press("Meta+End");
  await page.keyboard.insertText("<!-- one -->");
  // At the other end, so the editor makes it a step of its own.
  await page.keyboard.press("Meta+Home");
  await page.keyboard.insertText("<!-- two -->");
  const both = `<!-- two -->${first}<!-- one -->`;
  await expect(larger).toHaveText(both);

  // On, though the site has nothing to undo; and each press takes back one step of the editor's.
  await expect
    .poll(async () => (await menuBarItems(app, "Edit")).slice(0, 2))
    .toEqual([
      { label: "Undo", enabled: true },
      { label: "Redo", enabled: true },
    ]);
  await pressForReal(app, "z", "command down");
  await expect(larger).toHaveText(`${first}<!-- one -->`);
  await pressForReal(app, "z", "{command down, shift down}");
  await expect(larger).toHaveText(both);
  await chooseFromMenu(app, page, "Edit", "Undo");
  await expect(larger).toHaveText(`${first}<!-- one -->`);
  await chooseFromMenu(app, page, "Edit", "Redo");
  await expect(larger).toHaveText(both);
  await expect(promo).toHaveText("Sale");
});

test("marks a file from another website in Settings until its address is allowed there", async ({
  app,
  page,
}) => {
  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  // Settings opened before the mode has changed has no Custom Code.
  await expect(page.getByRole("status", { name: "Editor mode" })).toHaveText("Advanced mode on");
  // Its shortcut: on a Mac, Settings… is in the app's menu, not File.
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("tab", { name: "Custom Code" }).click();
  await expect(settings.locator(".cm-editor")).toHaveCount(4);
  const script = settings.getByRole("textbox", { name: "Script (custom.js)" });
  await script.click();
  await page.keyboard.insertText('fetch("https://cdn.example.com/a.json");');
  const problem = settings.getByText(/^Line 1: A file from another website/);
  await expect(problem).toBeVisible();

  await settings.getByRole("button", { name: "Add an Address" }).click();
  await settings.getByRole("textbox", { name: "Address" }).fill("https://cdn.example.com/a.json");
  await expect(problem).toHaveCount(0);
});
