import type { Page } from "@playwright/test";
import { ACTION_BAR_ACTION, ACTION_BAR_LABEL, SELECTED_COMPONENT } from "@webforge/engine/puck-dom";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { answerInMain } from "./main-answers.js";
import { chooseFromMenu, findMenuItem, hasMenuItem } from "./menus.js";
import { saveStatus } from "./save-status.js";
import { clickSettled } from "./settled.js";
import { expect, test } from "./test.js";

// Undo History panel and Undo toasts (1.11, D3, D4): deleting shows "Deleted … · Undo"; jumping to
// a step brings back the page and the selection of that moment (U3).

const STARTER_HEADING = "Welcome to our business";
const STARTER_TEXT = "Tell visitors what you do and why they will love it.";

/** The test's window: the fixture's (test.ts), its canvas waited for. */
let page: Page;

// The fixture's window, its app launched and closed for each test, and its canvas waited for, as
// the site CSS changes the layout when it arrives and clicks need the final positions.
test.beforeEach(async ({ page: window }) => {
  page = window;
  // Undo History is the left column's second tab, after Add.
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
  await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);
});

const canvas = () => editor(page).canvas;
const history = () => page.getByRole("list", { name: "Undo History" });
const step = (label: string) => history().getByRole("button", { name: label });
/** The label of Puck's action bar, which names the selected element. */
// The selected element's name, in its bar: a hovered element's chip is a label too (SP-1).
const selected = () => canvas().locator(`${SELECTED_COMPONENT} ${ACTION_BAR_LABEL}`);

/** Selects the starter heading and deletes it with Puck's action bar. */
async function deleteHeading(): Promise<void> {
  await canvas().locator("h1").click();
  await expect(selected()).toHaveText("Heading");
  // Once the bar has taken its place (#1462).
  const where = await clickSettled(
    canvas()
      .locator(ACTION_BAR_ACTION)
      .and(canvas().getByRole("button", { name: "Delete", exact: true })),
    "Delete",
  );
  await expect(canvas().locator("h1"), where).toHaveCount(0);
}

test.describe("Undo History and Undo toasts", () => {
  test("a delete shows “Deleted Heading · Undo”, and Undo brings the heading back selected", async () => {
    await deleteHeading();

    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Deleted Heading" });
    await expect(toast).toBeVisible();
    await expect(step("Deleted Heading")).toHaveAttribute("aria-current", "step");

    await toast.getByRole("button", { name: "Undo" }).click();

    await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);
    await expect(step("Opened page")).toHaveAttribute("aria-current", "step");
    // The step stays, greyed, until a new edit discards it; the heading is selected again.
    await expect(step("Deleted Heading")).toHaveAttribute("data-state", "undone");
    await expect(selected()).toHaveText("Heading");
  });

  test("Edit › Undo and Redo name the step they take back or make again (UI rules §8.3, #1739)", async ({
    app,
  }) => {
    // Nothing to undo yet: no item names a step. The title bar's bare Undo has its keys in its name
    // ("Undo Ctrl+Z"); macOS's menu bar lists it by its label, "Undo", and only once it's on. Undo
    // History is View's, but left out here too, should it move.
    expect(await hasMenuItem(app, page, "Edit", /^Undo (?!Ctrl\+Z$|History\b)/)).toBe(false);
    await deleteHeading();

    // In the title bar's Edit menu, or macOS's menu bar, which the renderer sends it.
    await expect.poll(() => findMenuItem(app, page, "Edit", "Undo Deleted Heading")).toBe("found");
    await chooseFromMenu(app, page, "Edit", "Undo Deleted Heading");
    await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);

    await expect.poll(() => findMenuItem(app, page, "Edit", "Redo Deleted Heading")).toBe("found");
    await chooseFromMenu(app, page, "Edit", "Redo Deleted Heading");
    await expect(canvas().locator("h1")).toHaveCount(0);
  });

  test("jumping to a step restores that moment's content and selection", async () => {
    await deleteHeading();
    // Select something else, so the jump has a selection to bring back.
    await canvas().getByText(STARTER_TEXT).click();
    await expect(selected()).toHaveText("Text");

    await step("Opened page").click();

    await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);
    await expect(selected()).toHaveText("Heading");

    await step("Deleted Heading").click();
    await expect(canvas().locator("h1")).toHaveCount(0);
    await expect(step("Deleted Heading")).toHaveAttribute("aria-current", "step");
  });

  test("the arrow beside Undo undoes back to a recent step, which Redo brings back (UX-16)", async () => {
    await deleteHeading();
    await canvas().getByText(STARTER_TEXT).click();
    await expect(selected()).toHaveText("Text");
    // Once the bar has taken its place, the Text's format menu in it (#1462).
    const where = await clickSettled(
      canvas()
        .locator(ACTION_BAR_ACTION)
        .and(canvas().getByRole("button", { name: "Delete", exact: true })),
      "Delete",
    );
    await expect(canvas().getByText(STARTER_TEXT), where).toHaveCount(0);

    await page.getByRole("button", { name: "Undo several steps" }).click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Deleted Text, Undoes this step",
      "Deleted Heading, Undoes 2 steps",
    ]);
    await menu.getByRole("menuitem", { name: /^Deleted Heading/ }).click();

    await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);
    await expect(canvas().getByText(STARTER_TEXT)).toHaveCount(1);
    await expect(step("Opened page")).toHaveAttribute("aria-current", "step");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(canvas().locator("h1")).toHaveCount(0);
    await expect(step("Deleted Heading")).toHaveAttribute("aria-current", "step");
  });

  test("two clicks at one point undo two steps, and nothing moves Undo, its arrow or Redo as the save status changes (#2846)", async ({
    app,
  }) => {
    const banner = page.getByRole("banner");
    const controls = ["Undo", "Undo several steps", "Redo"].map((name) =>
      banner.getByRole("button", { name, exact: true }),
    );
    const [undo] = controls;
    if (undo === undefined) throw new Error("no Undo");
    await deleteHeading();
    await canvas().getByText(STARTER_TEXT).click();
    await expect(selected()).toHaveText("Text");
    const where = await clickSettled(
      canvas()
        .locator(ACTION_BAR_ACTION)
        .and(canvas().getByRole("button", { name: "Delete", exact: true })),
      "Delete",
    );
    await expect(canvas().getByText(STARTER_TEXT), where).toHaveCount(0);
    await expect(saveStatus(page)).toHaveAttribute("data-status", "saved", { timeout: 15_000 });

    // From "Saved", which the first click makes "Saving…" (a change waiting for its save counts):
    // the second lands where the first did.
    const box = await undo.boundingBox();
    if (box === null) throw new Error("Undo isn't drawn");
    const point = [box.x + box.width / 2, box.y + box.height / 2] as const;
    await page.mouse.click(...point);
    await expect(saveStatus(page)).toHaveText("Saving…");
    await page.mouse.click(...point);
    await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);
    await expect(canvas().getByText(STARTER_TEXT)).toHaveCount(1);

    /** Where the three start at each size, in words or as marks. */
    const places = async () => {
      const at: Record<string, number[]> = {};
      for (const size of [
        { width: 1366, height: 768 },
        { width: 960, height: 600 },
        { width: 1366, height: 768, zoom: 1.25 },
      ]) {
        await sizeWindow(app, page, size);
        const lefts: number[] = [];
        for (const control of controls) lefts.push((await control.boundingBox())?.x ?? -1);
        at[JSON.stringify(size)] = lefts;
      }
      await sizeWindow(app, page, { width: 1366, height: 768 });
      return at;
    };
    await expect(saveStatus(page)).toHaveAttribute("data-status", "saved", { timeout: 15_000 });
    const saved = await places();

    const COMMIT = "project:commit";
    const letGo = await answerInMain(app, COMMIT, { held: true });
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(saveStatus(page)).toHaveAttribute("data-status", "saving");
    expect(await places()).toEqual(saved);
    await expect(saveStatus(page)).toHaveAttribute("data-status", "saving");
    await letGo();
    await expect(saveStatus(page)).toHaveAttribute("data-status", "saved", { timeout: 15_000 });

    const savesAgain = await answerInMain(app, COMMIT, {
      answer: { status: "failed", reason: "no-copy" },
    });
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(saveStatus(page)).toHaveAttribute("data-status", "error", { timeout: 15_000 });
    expect(await places()).toEqual(saved);
    await savesAgain();
  });
});
