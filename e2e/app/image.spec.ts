import type { Page } from "@playwright/test";
import { chooseZoom, clickOnCanvas, settledFit } from "./canvas-click.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { settled } from "./settled.js";
import { expect, test } from "./test.js";

// The Image element on the canvas (2.9), and its width handles (2.17): a grip on each edge of the
// selected Image, which snaps its width to a step as one undo step; the Edit panel's slider does
// the same from the keyboard.

test("shows an Image without its image as a hint to choose one, as the editor opens (#367)", async ({
  page,
}) => {
  const { canvas, left } = editor(page);
  await left.getByRole("tab", { name: "Elements" }).click();
  await left.getByRole("button", { name: "Image", exact: true }).click();

  await expect(canvas.locator(".site-image")).toHaveText(
    "No image yet: choose one in the Edit panel",
  );
});

test("narrows an Image by dragging a grip on its edge, snapping to a width, as one step", async ({
  page,
}) => {
  const { canvas, left } = editor(page);
  await left.getByRole("tab", { name: "Elements" }).click();
  await left.getByRole("button", { name: "Image", exact: true }).click();
  const image = canvas.locator(".site-image");
  await expect(image).toHaveCount(1);
  // A new element's classes reach the canvas's CSS a moment after it is placed: until then the
  // Image is one line high, then its 16:9 frame. Its grips sit halfway down its edges, so they
  // move: grabbed too early, the press lands on the Image and drags it instead (macOS CI).
  await expect
    .poll(() => image.evaluate((element) => element.getBoundingClientRect().height))
    .toBeGreaterThan(100);
  const width = () =>
    image.evaluate((element) => Math.round(element.getBoundingClientRect().width));
  // Placed, it is selected, as wide as its column, with a grip on each edge.
  const grip = canvas.locator('.wf-width-grip[data-side="right"]');
  await expect(grip).toBeVisible();
  await expect(canvas.locator('.wf-width-grip[data-side="left"]')).toBeVisible();
  const full = await width();
  expect(full).toBeGreaterThan(672);

  // Dragged in close to its middle: as narrow as it goes, Small (320 px).
  await settled(grip, "the width grip");
  const from = await grip.boundingBox();
  const box = await image.boundingBox();
  if (from === null || box === null) throw new Error("not shown");
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 10, y, { steps: 8 });
  await page.mouse.up();

  await expect.poll(width).toBe(320);

  // The grip follows its edge in: dragged 64 px out, centred, it is 448 px wide, Medium.
  const centreOf = async () => {
    const at = await grip.boundingBox();
    if (at === null) throw new Error("not shown");
    return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  };
  const edge = async () => {
    const shown = await image.boundingBox();
    return shown === null ? 0 : Math.round(shown.x + shown.width);
  };
  // Its target starts 4 px inside the edge, its bar across it, the rest outside (#1821).
  const innerSide = async () => (await grip.boundingBox())?.x ?? 0;
  await expect.poll(async () => Math.abs((await innerSide()) - (await edge()))).toBeLessThan(6);
  await settled(grip, "the width grip");
  const start = await centreOf();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 64, start.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(width).toBe(448);

  await left.getByRole("tab", { name: "Undo History" }).click();
  await expect(editor(page).undoSteps).toHaveText([
    "Changed Image width",
    "Changed Image width",
    "Added Image",
    "Opened page",
  ]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(width).toBe(320);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(width).toBe(full);
});

/**
 * Whether the selected Image shows its grips on a page that doesn't scroll sideways. By its scroll
 * width, not whether a scrollbar shows: macOS's can take no width.
 */
async function gripsInsidePage(page: Page): Promise<string> {
  const { canvas } = editor(page);
  if (await page.getByText("Something went wrong showing this page").isVisible())
    return "the page broke";
  if ((await canvas.locator(".wf-width-grip").count()) !== 2) return "no width grips";
  return canvas
    .locator("html")
    .evaluate((root) =>
      root.scrollWidth <= root.clientWidth
        ? "inside"
        : `the page scrolls sideways: ${root.scrollWidth} in ${root.clientWidth}`,
    );
}

test("an Image's width grips never widen the page, which broke it at common sizes (#2840)", async ({
  app,
  page,
}) => {
  await sizeWindow(app, page, { width: 1366, height: 768 });
  const { left, toolbar } = editor(page);
  await settledFit(page);
  await left.getByRole("tab", { name: "Elements" }).click();
  await left.getByRole("button", { name: "Image", exact: true }).click();
  // Selected as it's placed.
  await expect.poll(() => gripsInsidePage(page), { message: "placed, at Fit" }).toBe("inside");

  for (const scale of ["50%", "100%"] as const) {
    await chooseZoom(page, scale);
    await expect.poll(() => gripsInsidePage(page), { message: `at ${scale}` }).toBe("inside");
  }
  await chooseZoom(page, "fit");
  for (const device of ["Tablet", "Mobile"]) {
    await toolbar.getByRole("radio", { name: device }).click();
    await settledFit(page);
    await expect.poll(() => gripsInsidePage(page), { message: device }).toBe("inside");
  }
});

test.describe("an Image already on a short page", () => {
  test.use({
    siteFile: {
      name: "Short page",
      build: (site) => {
        const home = site.pages[site.homePageId];
        if (home === undefined) throw new Error("no home page");
        home.doc.content = [
          {
            type: "Section",
            props: { id: "photos", content: [{ type: "Image", props: { id: "photo" } }] },
          },
        ];
      },
    },
  });

  test("can be selected without breaking the page (#2840)", async ({ app, page }) => {
    await sizeWindow(app, page, { width: 1366, height: 768 });
    await settledFit(page);
    await clickOnCanvas(editor(page).canvas.locator(".site-image"));
    await expect.poll(() => gripsInsidePage(page)).toBe("inside");
  });

  test("one lower than its grips, at the page's end, never makes the page taller (#2840)", async ({
    app,
    page,
  }) => {
    await sizeWindow(app, page, { width: 1366, height: 768 });
    await settledFit(page);
    const { canvas } = editor(page);
    await clickOnCanvas(canvas.locator(".site-image"));
    await expect(canvas.locator(".wf-width-grip")).toHaveCount(2);
    // A strip that ends a page longer than its frame, with nothing after it.
    await canvas.locator("head").evaluate((head) => {
      const style = head.ownerDocument.createElement("style");
      style.textContent =
        "footer { display: none !important; } section { padding: 2000px 0 0 !important; } .site-image, .site-image * { height: 10px !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; }";
      head.append(style);
    });
    const heights = () =>
      canvas.locator("html").evaluate((root) => {
        const grips = root.querySelector<HTMLElement>(".wf-width-grips");
        const image = root.querySelector(".site-image");
        if (grips === null || image === null) return "no width grips";
        const ends = image.getBoundingClientRect().bottom;
        // They follow the Image a frame or two after it moves, and until then add nothing.
        if (Math.abs(grips.getBoundingClientRect().bottom - ends) > 2) return "grips not there yet";
        const shown = root.scrollHeight;
        grips.style.display = "none";
        const without = root.scrollHeight;
        grips.style.display = "";
        const low = image.getBoundingClientRect().height < 40;
        return low && without > root.clientHeight
          ? `${shown - without} px taller`
          : "not at the end";
      });
    await expect.poll(heights).toBe("0 px taller");
  });
});
