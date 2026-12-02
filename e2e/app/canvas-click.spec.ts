import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { CANVAS, COMPONENT } from "@webforge/engine/puck-dom";
import { clickOnCanvas, settledFit, sizeReadout } from "./canvas-click.js";
import { sizeWindow } from "./fits.js";
import { launchDesktopApp, waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { settled } from "./settled.js";

// The canvas click the e2e tests share (#465): it selects an element through Puck's wrapper, and
// still refuses a click something else would catch.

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

const heading = () => page.frameLocator(".editor__canvas iframe").locator("h1");

test("selects an element through its wrapper, a group, not a button", async () => {
  const wrapper = page.frameLocator(".editor__canvas iframe").locator(COMPONENT, {
    has: heading(),
  });
  await expect(wrapper.last()).toHaveAttribute("role", "group");

  const box = await heading().boundingBox();
  if (box === null) throw new Error("Heading not visible");
  await clickOnCanvas(heading(), { position: { x: box.width * 0.97, y: box.height - 2 } });

  await expect(
    page.getByRole("region", { name: "Right panels" }).getByRole("heading", { name: "Heading" }),
  ).toBeVisible();
});

test("refuses a click that a dialog over the canvas would catch", async () => {
  await chooseFromMenu(app, page, "Site", "Site Settings…");
  await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();

  await expect(clickOnCanvas(heading())).rejects.toThrow(/in the window, not the canvas/);
});

test("takes a press's point on the window to the canvas at its zoom, below and above 100% (#1831)", async () => {
  await sizeWindow(app, page, { width: 960, height: 600 });
  const zoom = page
    .getByRole("toolbar", { name: "Canvas" })
    .getByRole("combobox", { name: "Zoom" });
  for (const scale of ["fit", "200%"] as const) {
    if (scale === "fit") await settledFit(page);
    else {
      await zoom.selectOption(scale);
      await expect.poll(() => sizeReadout(page)).toMatch(/@ 200%$/);
    }
    // At 200% the heading is wider than the canvas: scrolled to the page's right edge, its end
    // shows, where the press goes (#1850).
    await heading().scrollIntoViewIfNeeded();
    await page
      .locator(CANVAS)
      .first()
      .evaluate((scroller) => {
        scroller.scrollLeft = scroller.scrollWidth;
      });
    const box = await heading().boundingBox();
    if (box === null) throw new Error("Heading not visible");
    // 97% of the way along it on the window is its own at any zoom: in the frame's pixels that's
    // 97% of its width there too, not 97% times the zoom.
    const shown = await settled(heading(), `the heading at ${scale}`, {
      at: { x: box.width * 0.97, y: box.height / 2 },
      scroll: false,
    });
    expect(Math.abs(shown.width - box.width)).toBeLessThan(2);
  }
  // Half its width past its end isn't its own: a press there would miss it.
  const box = await heading().boundingBox();
  if (box === null) throw new Error("Heading not visible");
  await expect(
    settled(heading(), "the heading, pressed past its end", {
      at: { x: box.width * 1.5, y: box.height / 2 },
    }),
  ).rejects.toThrow(/a press there hits/);
});
