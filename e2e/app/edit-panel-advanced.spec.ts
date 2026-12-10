import type { Page } from "@playwright/test";
import { editor } from "./editor.js";
import { CANVAS_START_TIMEOUT_MS, type WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { expect, test } from "./test.js";

// The Edit panel's Advanced tab (Advanced mode, F-ED-11): CSS classes, attributes and the anchor
// go onto the element's own HTML on the canvas, each change one labelled undo step.

let app: WebforgeApp;
let page: Page;

// The fixture's app and window (test.ts), launched and closed for each test.
test.beforeEach(({ app: launched, page: window }) => {
  app = launched;
  page = window;
});

const canvas = () => editor(page).canvas;
const panel = () => editor(page).right;
const steps = () => editor(page).undoSteps;
const selectHeading = () => editor(page).selectHeading();

test("sets an element's anchor and classes on the Advanced tab, in Advanced mode only", async () => {
  await selectHeading();
  await expect(panel().getByRole("tab", { name: "Advanced" })).toHaveCount(0);

  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await selectHeading();
  await panel().getByRole("tab", { name: "Advanced" }).click();
  const anchor = panel().getByLabel("Anchor ID");
  await anchor.fill("Our welcome");
  await anchor.press("Enter");
  await expect(panel().getByText(/lowercase letters/)).toBeVisible();
  await anchor.fill("welcome");
  await anchor.press("Enter");
  const classes = panel().getByLabel("CSS classes");
  await classes.fill("italic");
  await classes.press("Enter");

  const heading = canvas().locator(".site-heading");
  await expect(heading).toHaveAttribute("id", "welcome");
  await expect(heading).toHaveClass(/(^| )italic$/);
  // The site's CSS is compiled with the new class too. Seconds after the app starts, the one
  // canvas styles worker is still busy with the site's first compiles and the class catalogue
  // Advanced mode loads, so on a cold, busy runner this compile waits behind them as the first did
  // (#1617): Windows went past 5 s.
  await expect(heading).toHaveCSS("font-style", "italic", { timeout: CANVAS_START_TIMEOUT_MS });
  // In Advanced mode, Layers shares the left column with Undo History, and comes first.
  await page.getByRole("tab", { name: "Undo History" }).click();
  await expect(steps()).toHaveText([
    "Changed Heading CSS classes",
    "Changed Heading anchor ID",
    "Opened page",
  ]);
});

test("suggests the site's classes as one is typed, and warns about one that makes no style (#276)", async () => {
  await chooseFromMenu(app, page, "View", "Use Advanced Mode");
  await selectHeading();
  await panel().getByRole("tab", { name: "Advanced" }).click();
  const classes = panel().getByRole("combobox", { name: "CSS classes" });
  const heading = canvas().locator(".site-heading");
  const before = await heading.evaluate((element) => getComputedStyle(element).backgroundColor);

  // Suggested from every class the site's styles support, the theme's colours included, once the
  // canvas styles worker has listed them.
  await expect(panel().getByRole("button", { name: "Browse classes…" })).toBeEnabled();
  await classes.click();
  await page.keyboard.type("bg-pri");
  await expect(panel().getByRole("option", { name: "bg-primary", exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(classes).toHaveValue("bg-primary ");
  await page.keyboard.press("Enter");

  await expect(heading).toHaveClass(/(^| )bg-primary$/);
  await expect
    .poll(() => heading.evaluate((element) => getComputedStyle(element).backgroundColor))
    .not.toBe(before);
  await page.getByRole("tab", { name: "Undo History" }).click();
  await expect(steps()).toHaveText(["Changed Heading CSS classes", "Opened page"]);

  // A typo still saves, with a warning that says what was meant.
  await classes.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" pading-4");
  if (await panel().getByRole("listbox").isVisible()) await page.keyboard.press("Escape");
  await page.keyboard.press("Enter");
  await expect(
    panel().getByText("No style called “pading-4”. Check the name: did you mean “p-4”?"),
  ).toBeVisible();
  await expect(heading).toHaveClass(/(^| )pading-4$/);
});
