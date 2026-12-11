import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { DRAWER_ITEM } from "@webforge/engine/puck-dom";
import { clickOnCanvas } from "./canvas-click.js";
import { below, boxOf, drag } from "./drag.js";
import { launchDesktopApp, waitForCanvas } from "./launch.js";

// Add panel (1.13, F-ED-1): sections and elements added by click or drag, each one "Added …"
// step; never the Header, Footer or an FAQ's questions; the canvas's + opens it at its place;
// hidden in Content mode.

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

const canvas = () => page.frameLocator(".editor__canvas iframe");
const left = () => page.getByRole("region", { name: "Left panels" });
const item = (name: string) => left().getByRole("button", { name, exact: true });
const steps = () => page.locator(".undo-history__step");

test("adds sections and elements by click, never the Header, Footer or a question", async () => {
  await expect(left().getByRole("tab", { name: "Add" })).toHaveAttribute("aria-selected", "true");
  await expect(item("Hero")).toBeVisible();
  await expect(item("Header")).toHaveCount(0);
  await expect(item("Footer")).toHaveCount(0);

  // Nothing selected: the Hero goes at the end of the page, and is selected.
  await item("Hero").click();
  await expect(canvas().locator(".site-hero")).toHaveCount(1);
  await left().getByRole("tab", { name: "Elements" }).click();
  await expect(item("Question")).toHaveCount(0);
  // The Hero takes no elements: the Text goes into the Section before it.
  await item("Text").click();
  await expect(canvas().locator(".site-section [contenteditable]")).toHaveCount(3);

  await left().getByRole("tab", { name: "Undo History" }).click();
  await expect(steps()).toHaveText(["Added Text", "Added Hero", "Opened page"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(canvas().locator(".site-section [contenteditable]")).toHaveCount(2);
});

test("adds a Booking button, a Button preset reading Book now, as one step (2.11)", async () => {
  await left().getByRole("tab", { name: "Elements" }).click();

  await item("Booking button").click();

  // Greyed out until it has a link, which the export needs (#1256).
  const button = canvas().locator(".site-button .btn");
  await expect(button).toHaveText("Book now");
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await left().getByRole("tab", { name: "Undo History" }).click();
  await expect(steps()).toHaveText(["Added Button", "Opened page"]);
});

test("the canvas's + opens Add at its place, even with the left panels hidden", async () => {
  await page.keyboard.press("ControlOrMeta+Alt+b");
  await expect(left()).toBeHidden();
  const section = canvas().locator(".site-section");
  const box = await section.boundingBox();
  if (box === null) throw new Error("Section not visible");
  // The Section's bottom padding selects the Section itself.
  await clickOnCanvas(section, { position: { x: 10, y: box.height - 4 } });

  await canvas().getByRole("button", { name: "Add a section here" }).click();
  // The place note is one status; the search's empty state, empty for now, is another (#1741).
  const placeNote = left()
    .getByRole("status")
    .filter({ hasText: /Choose a section to add/ });
  await expect(placeNote).toHaveText(/Choose a section to add after Section\./);
  await item("FAQ").click();

  await expect(left()).toBeVisible();
  await expect(canvas().locator(".site-faq")).toHaveCount(1);
  await expect(placeNote).toHaveCount(0);
});

test("drags a section onto the page, as one step; nothing offers the Header, Footer or a question", async () => {
  // Puck's own component list is hidden: the only drag sources shown are the Add panel's items.
  await expect(item("Hero")).toBeVisible();
  await expect(
    page
      .locator(
        '[data-testid="drawer-item:Header"], [data-testid="drawer-item:Footer"], [data-testid="drawer-item:FaqItem"]',
      )
      .filter({ visible: true }),
  ).toHaveCount(0);
  await expect(item("Hero").locator(DRAWER_ITEM).first()).toBeAttached();
  await drag(page, item("Hero"), await below(canvas().locator(".site-section")));

  await expect(canvas().locator(".site-hero")).toHaveCount(1);
  await left().getByRole("tab", { name: "Undo History" }).click();
  await expect(steps()).toHaveText(["Added Hero", "Opened page"]);
});

// A right-click's menu on an item the canvas can drag in (#1975): a right-click (and on macOS a
// Ctrl+click, a press of the main button) opens the menu, and a move to the page then drops nothing.
for (const how of ["a right-click", "a Ctrl+click on macOS"] as const) {
  test(`${how} on an item opens its menu, and moving to the page then adds nothing`, async () => {
    test.skip(how !== "a right-click" && process.platform !== "darwin", "macOS's own gesture");
    const hero = await boxOf(item("Hero"), "Hero's item");
    await page.mouse.move(hero.x + hero.width / 2, hero.y + hero.height / 2);
    if (how === "a right-click") {
      await page.mouse.down({ button: "right" });
      await page.mouse.up({ button: "right" });
    } else {
      await page.keyboard.down("Control");
      await page.mouse.down();
      await page.mouse.up();
      await page.keyboard.up("Control");
    }
    const menu = page.getByRole("menu", { name: "Hero" });
    await expect(menu.getByRole("menuitem", { name: "Add to Favourites" })).toBeVisible();

    // Where a drag from the item would drop: over the page, pressed and let go there.
    const drop = await below(canvas().locator(".site-section"));
    await page.mouse.move(drop.x, drop.y, { steps: 10 });
    await page.mouse.down();
    await page.mouse.up();
    await expect(menu).toHaveCount(0);
    // Gone, having faded: the focus stays on the page pressed, not taken back to the item, and
    // still does two frames later, past the closing menu's own handling as its content goes.
    await expect(page.locator(".editor__canvas iframe")).toBeFocused();
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    await expect(page.locator(".editor__canvas iframe")).toBeFocused();
    await expect(item("Hero")).not.toBeFocused();

    await expect(canvas().locator(".site-hero")).toHaveCount(0);
    await left().getByRole("tab", { name: "Undo History" }).click();
    await expect(steps()).toHaveText(["Opened page"]);
  });
}

test("is hidden in Content mode", async () => {
  await page.getByRole("radio", { name: "Content", exact: true }).click();

  await expect(left().getByRole("tab", { name: "Add" })).toHaveCount(0);
  await page.getByRole("radio", { name: "Design", exact: true }).click();
  await expect(left().getByRole("tab", { name: "Add" })).toBeVisible();
});
