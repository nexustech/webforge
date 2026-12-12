import type { ElectronApplication, Page } from "@playwright/test";
import { RICH_TEXT, RICH_TEXT_MENU } from "@webforge/engine/puck-dom";
import { clickOnCanvas, settledFit } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { editor } from "./editor.js";
import { chooseFromMenu } from "./menus.js";
import { expect, test } from "./test.js";

// The keyboard shortcut standard (1.38, F-ED-27): the sheet from the Help menu and `?`, the view
// keys, Electron's own zoom keys gone, and no shortcut taking keys from text being typed.

/** The fixture's window (test.ts), its app launched and closed for each test. */
let page: Page;

test.beforeEach(({ page: window }) => {
  page = window;
});

const mac = process.platform === "darwin";
const canvas = () => editor(page).canvas;
const toolbar = () => editor(page).toolbar;
const sheet = () => page.getByRole("dialog", { name: "Keyboard Shortcuts" });
const palette = () => page.getByRole("dialog", { name: "Commands" });
const panel = () => editor(page).right;
const device = (name: "Desktop" | "Tablet" | "Mobile") => toolbar().getByRole("radio", { name });
/** `app`'s whole window's zoom, which Electron's default menu changed on Ctrl/Cmd + = and −. */
const windowZoom = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor(),
  );

/** Selects the heading by clicking past the end of its text (clicking the text edits it). */
async function selectHeading(): Promise<void> {
  const heading = canvas().locator(".site-heading");
  const box = await heading.boundingBox();
  if (box === null) throw new Error("Heading not visible");
  await clickOnCanvas(heading, { position: { x: box.width * 0.97, y: box.height - 2 } });
}

test("lists every shortcut in a sheet, from the Help menu and from ?", async ({ app }) => {
  await chooseFromMenu(app, page, "Help", "Keyboard Shortcuts");

  await expect(sheet()).toBeVisible();
  const editing = sheet().getByRole("region", { name: "Editing" });
  await expect(editing.getByText("Duplicate", { exact: true })).toBeVisible();
  await expect(editing.locator("dd").filter({ hasText: mac ? "⌘D" : "Ctrl+D" })).toHaveCount(1);
  // A Mac keyboard has no Delete key: the sheet shows Cmd+Backspace there.
  await expect(
    editing
      .locator("dd")
      .filter({ hasText: mac ? "⌘⌫" : "Ctrl+Backspace" })
      .first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet()).toBeHidden();

  // Esc gave the focus back to where it was as Help opened: with nothing focused then, to Help's
  // title (#2385). A plain key such as ? doesn't run a command while a control has the focus, by
  // design (`isFocusedControl` in commands.ts), as after any toolbar button's dialog closes. So ? is
  // pressed from the page, as a person would after clicking back into the editor.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Shift+Slash");
  await expect(sheet()).toBeVisible();
});

/** Gives `app`'s window a size, its CSS pixels the same at the default interface zoom. */
async function resizeWindow(
  app: ElectronApplication,
  width: number,
  height: number,
): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, size) => {
      const window = BrowserWindow.getAllWindows()[0];
      window?.unmaximize();
      window?.setBounds({ x: 40, y: 40, ...size });
    },
    { width, height },
  );
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(width);
}

/** The left edges of the sheet's groups: one for each column. */
const columns = () =>
  sheet()
    .getByRole("region")
    .evaluateAll(
      (groups) => new Set(groups.map((group) => group.getBoundingClientRect().left)).size,
    );

/** Rows wider than their group, and how much wider the dialog's content is than the dialog. */
const overflow = () =>
  sheet().evaluate((dialog) => ({
    sideways: dialog.scrollWidth - dialog.clientWidth,
    rows: [...dialog.querySelectorAll("section dl > div")]
      .filter(
        (row) =>
          row.scrollWidth > row.clientWidth ||
          row.getBoundingClientRect().right >
            (row.closest("section")?.getBoundingClientRect().right ?? 0) + 0.5,
      )
      .map((row) => row.textContent),
  }));

test("lays the sheet out in columns that fit the window, never scrolling sideways (#1410)", async ({
  app,
}) => {
  for (const [width, height, wide] of [
    [1280, 800, 3],
    [960, 600, 2],
  ] as const) {
    await resizeWindow(app, width, height);
    await page.keyboard.press("Shift+Slash");
    await expect(sheet()).toBeVisible();
    await expect.poll(columns, `${width} px`).toBe(wide);
    expect(await overflow(), `${width} px`).toEqual({ sideways: 0, rows: [] });
    await page.keyboard.press("Escape");
    await expect(sheet()).toBeHidden();
  }
});

test("finds shortcuts by name or keys, and Esc clears the search before it closes (#1410)", async () => {
  await page.keyboard.press("Shift+Slash");
  const search = sheet().getByRole("searchbox", { name: "Search shortcuts" });
  await expect(search).toBeFocused();
  const headings = sheet().getByRole("heading", { level: 3 });
  const groups = await headings.count();

  await search.fill("zoom");
  await expect(headings).toHaveText(["View"]);
  await search.fill(mac ? "⌘D" : "Ctrl+D");
  await expect(headings).toHaveText(["Editing"]);
  await expect(sheet().getByRole("status")).toHaveText("1 shortcut");

  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(headings).toHaveCount(groups);
  await page.keyboard.press("Escape");
  await expect(sheet()).toBeHidden();
});

test("switches device views and zooms the canvas from the keyboard, not the window", async ({
  app,
}) => {
  const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
  // The size readout, once the canvas has measured the page: in its name, shown or not (#1008).
  await expect(
    toolbar().getByRole("button", { name: /^Page size \d{4} × \d+ @ \d+%/ }),
  ).toBeVisible();

  await page.keyboard.press("ControlOrMeta+2");
  await expect(device("Tablet")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ControlOrMeta+3");
  await expect(device("Mobile")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ControlOrMeta+1");
  await expect(device("Desktop")).toHaveAttribute("aria-checked", "true");

  // Once Desktop is drawn at Fit: a zoom chosen while the view still changes goes back to Fit
  // (#1806).
  await settledFit(page);
  await page.keyboard.press("ControlOrMeta+0");
  await expect(zoom).toHaveValue("1");
  await page.keyboard.press("ControlOrMeta+Minus");
  await expect(zoom).toHaveValue("0.75");
  await page.keyboard.press("ControlOrMeta+Equal");
  await expect(zoom).toHaveValue("1");
  // Ctrl/Cmd + Shift + = makes +, as people press it for "zoom in".
  await page.keyboard.press("ControlOrMeta+Shift+Equal");
  await expect(zoom).toHaveValue("1.5");
  await page.keyboard.press("ControlOrMeta+9");
  await expect(zoom).toHaveValue("fit");

  expect(await windowZoom(app)).toBe(1);
});

test("leaves keys to a text field being typed in, except the app's own Mod keys", async () => {
  await selectHeading();
  const field = panel().getByLabel("Text", { exact: true });
  await field.click();
  await placeCaret(field, "end");

  // ?, Backspace and the arrows are the field's.
  await page.keyboard.type(" now?", { delay: 20 });
  await page.keyboard.press("Backspace");
  await page.keyboard.press("ArrowLeft");
  await expect(field).toHaveValue("Welcome to our business now");
  await expect(sheet()).toBeHidden();
  await expect(canvas().locator(".site-heading")).toHaveCount(1);
  // Mod+K is text's (a link in rich text): only Mod+P opens the palette here.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette()).toBeHidden();
  await page.keyboard.press("ControlOrMeta+p");
  await expect(palette()).toBeVisible();
});

test("leaves ? to rich text edited on the canvas, where Mod+K links", async () => {
  const text = canvas().getByText("Tell visitors what you do and why they will love it.");
  const editor = canvas().locator(`.site-text ${RICH_TEXT}`);
  // Clicking the text edits it (F-ED-3).
  await text.click();
  await editor.click();
  await placeCaret(editor, "end");

  await page.keyboard.type("?", { delay: 20 });
  await page.keyboard.press("ControlOrMeta+k");

  await expect(editor).toContainText("love it.?");
  await expect(sheet()).toBeHidden();
  await expect(palette()).toBeHidden();
});

test("in rich text: Mod+K links, Shift+Space types a non-breaking space, Alt+Enter splits the element", async () => {
  const text = canvas().getByText("Tell visitors what you do and why they will love it.");
  const richText = canvas().locator(`.site-text ${RICH_TEXT}`);
  await text.click();
  await richText.click();

  // Mod+K with a word selected asks for the link, as the toolbar's Link… does.
  await placeCaret(richText, "end");
  await page.keyboard.press("Shift+ControlOrMeta+ArrowLeft");
  // Once the editor has the selection: the toolbar's Link… turns on with it.
  await expect(
    canvas().locator(RICH_TEXT_MENU).getByRole("button", { name: "Link…" }),
  ).toBeEnabled();
  await page.keyboard.press("ControlOrMeta+k");
  const link = page.getByRole("dialog", { name: "Link" });
  await expect(link).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(link).toHaveCount(0);

  await richText.click();
  await placeCaret(richText, "start");
  await page.keyboard.type("Open", { delay: 20 });
  await page.keyboard.press("Shift+Space");
  await expect(richText).toContainText("Open Tell visitors");

  // Split just before "Tell": one step, the second half in an element of its own.
  await page.keyboard.press("Alt+Enter");
  await expect(canvas().locator(".site-text")).toHaveCount(2);
  await expect(canvas().locator(".site-text").first()).toHaveText("Open ");
  await expect(canvas().locator(".site-text").nth(1)).toHaveText(
    "Tell visitors what you do and why they will love it.",
  );
  await page.keyboard.press("Escape");
  // The first editor, left, keeps its half: it doesn't write its old text back.
  await expect(canvas().locator(".site-text").first()).toHaveText("Open\u00a0");
  const left = editor(page).left;
  await left.getByRole("tab", { name: "Undo History" }).click();
  await expect(editor(page).undoSteps.first()).toHaveText("Split Text");

  // One step: undo joins it again, with what was typed.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(canvas().locator(".site-text")).toHaveCount(1);
  await expect(canvas().locator(".site-text")).toHaveText(
    "Open\u00a0Tell visitors what you do and why they will love it.",
  );
});
