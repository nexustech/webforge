import type { Page } from "@playwright/test";
import { LEFT_PANELS, RIGHT_PANELS } from "./selectors.js";

/**
 * The editor's side panels, open and folded to their strips (#1166): the one place e2e finds them
 * (#2441, held by `tools/biome/no-inline-side-panels.grit`). `editor(page)` gives them, and a
 * helper `editor.ts` itself imports (`canvas-click.ts`, `drag.ts`) takes them from here.
 */
export function sidePanels(page: Page) {
  return {
    /** The left panels: Add, Pages, Layers, Media… */
    left: page.getByRole("region", { name: LEFT_PANELS }),
    /** The right panels: Edit, Site, Theme… */
    right: page.getByRole("region", { name: RIGHT_PANELS }),
    /** The left panels folded to a strip of their tabs' icons (#1166). */
    leftStrip: page.getByRole("navigation", { name: `${LEFT_PANELS}, collapsed` }),
    /** The right panels folded to a strip of their tabs' icons. */
    rightStrip: page.getByRole("navigation", { name: `${RIGHT_PANELS}, collapsed` }),
  };
}
