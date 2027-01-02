import { type ElectronApplication, expect, type Locator, type Page } from "@playwright/test";
import { componentSelector, DRAWER_ITEM, RICH_TEXT } from "@webforge/engine/puck-dom";
import { clickOnCanvas, selectSection } from "./canvas-click.js";
import { boxOf } from "./drag.js";
import { CANVAS_FRAME, UNDO_STEP } from "./selectors.js";
import { sidePanels } from "./side-panels.js";

// The editor's parts, as a spec finds them (#1978), from the selectors written once in
// `selectors.ts`. A spec takes them with `editor(page)`.

/** The editor in `page`: its regions, and what a spec does with them. */
export function editor(page: Page) {
  const canvas = page.frameLocator(CANVAS_FRAME);
  const panels = sidePanels(page);
  const { left, right } = panels;
  return {
    /** The page being edited, inside the canvas's frame. */
    canvas,
    /** The rich text of element `id` on the canvas. */
    richText: (id: string) => canvas.locator(`${componentSelector(id)} ${RICH_TEXT}`),
    /** The side panels, open and folded (`side-panels.ts`). */
    ...panels,
    /** The bottom panel: the Stylesheet, the AI chat… */
    drawer: page.getByRole("region", { name: "Bottom panel" }),
    /** The canvas's toolbar: zoom, device view, page shown. */
    toolbar: page.getByRole("toolbar", { name: "Canvas" }),
    /** The Undo History panel's steps, newest first. */
    undoSteps: page.locator(UNDO_STEP),
    /** Where the history stands in the panel: 0 at the newest step, counting back to the first. */
    undoPosition: () =>
      page
        .locator(UNDO_STEP)
        .evaluateAll((all) =>
          all.findIndex((step) => step.getAttribute("aria-current") === "step"),
        ),

    /**
     * Selects a heading on the canvas, the page's first by default, as a person does: a click past
     * the end of its text, at its bottom edge, where a click on the text would start editing it.
     * Waits for the Edit panel to show it.
     */
    async selectHeading(heading: Locator = canvas.locator(".site-heading").first()) {
      const box = await heading.boundingBox();
      if (box === null) throw new Error("the heading isn't on the canvas");
      await clickOnCanvas(heading, { position: { x: box.width * 0.97, y: box.height - 2 } });
      await expect(right.getByRole("heading", { name: "Heading", exact: true })).toBeVisible();
    },

    /** Selects a section, the page's first by default, in its padding (`canvas-click.ts`). */
    selectSection: (section?: Locator, name?: string) => selectSection(page, section, name),

    /** `target`'s box on the window once it shows, named `name` in a failure (`drag.ts`). */
    boxOf: (target: Locator, name: string) => boxOf(target, name),

    /**
     * Hides the panels on one side of the window, or shows them again, with the panels' own button
     * (#1412): the title bar has none (UR-16).
     */
    async togglePanels(side: "Left" | "Right" | "Bottom") {
      const hide = page.getByRole("button", { name: `Hide ${side} Panel` });
      const show = page.getByRole("button", { name: `Show ${side} Panel` });
      await hide.or(show).click();
    },

    /** Adds `name` from the Add panel's `group` (Elements or Sections), which selects it. */
    async addFromPanel(group: "Elements" | "Sections", name: string) {
      await left.getByRole("tab", { name: "Add", exact: true }).click();
      await left.getByRole("tab", { name: group, exact: true }).click();
      await left.getByRole("button", { name, exact: true }).first().click();
    },

    /** The Add panel's element `name`, on its Elements tab (1.13), to drag onto the canvas. */
    async addPanelElement(name: string): Promise<Locator> {
      await left.getByRole("tab", { name: "Add", exact: true }).click();
      await left.getByRole("tab", { name: "Elements", exact: true }).click();
      // First, as what suits the selected element is listed twice: under Suggested too.
      const item = left.getByRole("button", { name, exact: true }).first();
      // The canvas adds its drag handle to a newly shown item a moment later.
      await expect(item.locator(DRAWER_ITEM).first()).toBeAttached();
      return item;
    },

    /** The Layers panel's row for `name` (its start, as "FAQ" or "Hero"), the panel shown first. */
    async layersRow(name: string | RegExp): Promise<Locator> {
      await left.getByRole("tab", { name: "Layers", exact: true }).click();
      const starts =
        typeof name === "string"
          ? new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)
          : name;
      return left.getByRole("treeitem", { name: starts }).first();
    },
  };
}

/**
 * Shows the Undo History panel as `app` starts, before the canvas is waited for: a launch's
 * `afterStart` (test.ts), for a spec whose steps read the panel from the first, as
 * `test.use({ launch: { afterStart: showUndoHistoryAtStart } })`.
 */
export async function showUndoHistoryAtStart(
  app: Pick<ElectronApplication, "firstWindow">,
): Promise<void> {
  await editor(await app.firstWindow())
    .left.getByRole("tab", { name: "Undo History" })
    .click();
}

/**
 * Opens the side column's tab `tab`: from the column's tabs, or, where the window is too narrow to
 * show the column, from the strip it folds into (#1166).
 */
export async function sideTab(page: Page, side: "Left" | "Right", tab: string): Promise<Locator> {
  const { left, right, leftStrip, rightStrip } = editor(page);
  const region = side === "Left" ? left : right;
  if (await region.isVisible()) {
    await region.getByRole("tab", { name: tab, exact: true }).click();
  } else {
    await (side === "Left" ? leftStrip : rightStrip)
      .getByRole("button", { name: tab, exact: true })
      .click();
  }
  await expect(region).toBeVisible();
  return region;
}
