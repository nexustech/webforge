import { type ElectronApplication, expect, type Locator, type Page } from "@playwright/test";
import { clickOnCanvas, selectSection } from "./canvas-click.js";
import { boxOf } from "./drag.js";
import { CANVAS_FRAME, LEFT_PANELS, RIGHT_PANELS, UNDO_STEP } from "./selectors.js";

// The editor's parts, as a spec finds them (#1978), from the selectors written once in
// `selectors.ts`. A spec takes them with `editor(page)`.

/** The editor in `page`: its regions, and what a spec does with them. */
export function editor(page: Page) {
  const canvas = page.frameLocator(CANVAS_FRAME);
  const left = page.getByRole("region", { name: LEFT_PANELS });
  const right = page.getByRole("region", { name: RIGHT_PANELS });
  return {
    /** The page being edited, inside the canvas's frame. */
    canvas,
    /** The left panels: Add, Pages, Layers, Media… */
    left,
    /** The right panels: Edit, Site, Theme… */
    right,
    /** The left panels folded to a strip of their tabs' icons (#1166). */
    leftStrip: page.getByRole("navigation", { name: `${LEFT_PANELS}, collapsed` }),
    /** The right panels folded to a strip of their tabs' icons. */
    rightStrip: page.getByRole("navigation", { name: `${RIGHT_PANELS}, collapsed` }),
    /** The bottom panel: the Stylesheet, the AI chat… */
    drawer: page.getByRole("region", { name: "Bottom panel" }),
    /** The canvas's toolbar: zoom, device view, page shown. */
    toolbar: page.getByRole("toolbar", { name: "Canvas" }),
    /** The Undo History panel's steps, newest first. */
    undoSteps: page.locator(UNDO_STEP),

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

    /** Adds `name` from the Add panel's `group` (Elements or Sections), which selects it. */
    async addFromPanel(group: "Elements" | "Sections", name: string) {
      await left.getByRole("tab", { name: "Add", exact: true }).click();
      await left.getByRole("tab", { name: group, exact: true }).click();
      await left.getByRole("button", { name, exact: true }).first().click();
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
