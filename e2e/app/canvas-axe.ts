import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { waitForCanvas } from "./launch.js";
import { CANVAS_FRAME } from "./selectors.js";

/**
 * axe-core, as `@axe-core/playwright` has it: run in the canvas's own frame, which AxeBuilder's
 * frame handling in Electron doesn't reach on every platform (2.15c).
 */
const AXE_SOURCE = readFileSync(
  createRequire(createRequire(import.meta.url).resolve("@axe-core/playwright")).resolve(
    "axe-core/axe.min.js",
  ),
  "utf8",
);

/**
 * What axe found on the canvas: its violations, each with the elements it found them on (so a
 * failure says where), and how many rules passed.
 */
type CanvasAxeResults = {
  readonly violations: readonly {
    readonly id: string;
    readonly help: string;
    readonly targets: readonly string[];
  }[];
  readonly passes: number;
};

/**
 * Runs axe (WCAG 2.1 A and AA) on the page the canvas draws, inside its frame: what the editor adds
 * to it included (#465). Once the site's compiled CSS and fonts are in: a page shown before them
 * has the browser's own blue links on the theme's dark surfaces, which fail for a moment (#476).
 */
export async function canvasAxe(page: Page): Promise<CanvasAxeResults> {
  await waitForCanvas(page);
  const element = await page.locator(CANVAS_FRAME).elementHandle();
  const frame = await element?.contentFrame();
  if (frame === null || frame === undefined) throw new Error("No canvas frame");
  // Once its transitions have finished: a colour part-way through one (the theme's arriving on a
  // link, a button) is neither the old one nor the new. Endless animations are left running.
  await frame.evaluate(async () => {
    const settling = document
      .getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY)
      .map((animation) => animation.finished.catch(() => undefined));
    await Promise.race([
      Promise.all(settling),
      new Promise((resolve) => setTimeout(resolve, 3_000)),
    ]);
  });
  await frame.evaluate(AXE_SOURCE);
  return frame.evaluate(
    async (tags) => {
      const { axe } = window as unknown as {
        axe: {
          run(
            context: Document,
            options: object,
          ): Promise<{
            violations: { id: string; help: string; nodes: { target: unknown[] }[] }[];
            passes: unknown[];
          }>;
        };
      };
      const { violations, passes } = await axe.run(document, {
        runOnly: { type: "tag", values: tags },
      });
      return {
        violations: violations.map(({ id, help, nodes }) => ({
          id,
          help,
          targets: nodes.map((node) => node.target.map(String).join(" ")),
        })),
        passes: passes.length,
      };
    },
    ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
  );
}
