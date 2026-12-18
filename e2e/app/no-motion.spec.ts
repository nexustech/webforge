import type { Frame, Page } from "@playwright/test";
import { NO_MOTION_ID } from "../no-motion.js";
import { waitForCanvas } from "./launch.js";
import { CANVAS_FRAME } from "./selectors.js";
import { expect, test } from "./test.js";

// The app's E2E tests run with motion off (#1493): its windows and the canvas's frame ask for
// reduced motion and have the no-motion sheet, unless a test turns motion on.

/** The canvas's frame: the page shown. */
async function canvasFrame(page: Page): Promise<Frame> {
  const handle = await page.locator(CANVAS_FRAME).elementHandle();
  const frame = await handle?.contentFrame();
  if (frame === null || frame === undefined) throw new Error("No canvas frame");
  return frame;
}

/**
 * Whether `frame` has the sheet and asks for reduced motion, and how long a button eases and
 * animates for.
 */
function motionIn(frame: Frame) {
  return frame.evaluate((id) => {
    const probe = document.createElement("button");
    probe.style.transition = "opacity 2s";
    probe.style.animation = "e2e-probe 2s";
    document.body.append(probe);
    const { transitionDuration, animationDuration } = getComputedStyle(probe);
    probe.remove();
    return {
      sheet: document.getElementById(id) !== null,
      reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      // Seconds: browsers write 0.01 ms as 1e-05s or 0.00001s.
      transition: Number.parseFloat(transitionDuration),
      animation: Number.parseFloat(animationDuration),
    };
  }, NO_MOTION_ID);
}

test("turns motion off in the window and on the canvas, by default", async ({ page }) => {
  for (const frame of [page.mainFrame(), await canvasFrame(page)]) {
    await expect
      .poll(() => motionIn(frame))
      .toEqual({
        sheet: true,
        reduced: true,
        // No transitions at all (#1497), and animations that still end, for Radix's closings.
        transition: 0,
        animation: 0.00001,
      });
  }
  // A page of its own reloaded keeps it.
  await page.reload();
  await waitForCanvas(page);
  await expect.poll(async () => motionIn(await canvasFrame(page))).toMatchObject({ sheet: true });
  await expect.poll(() => motionIn(page.mainFrame())).toMatchObject({ sheet: true });
});

test.describe(() => {
  test.use({ launch: { motion: true } });

  test("leaves motion as people see it for a test that turns it on", async ({ page }) => {
    for (const frame of [page.mainFrame(), await canvasFrame(page)]) {
      expect(await motionIn(frame)).toEqual({
        sheet: false,
        reduced: false,
        transition: 2,
        animation: 2,
      });
    }
  });
});
