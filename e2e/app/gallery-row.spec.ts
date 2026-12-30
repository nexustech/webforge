import type { FrameLocator, Locator, Page } from "@playwright/test";
import {
  ACTION_BAR,
  COMPONENT_ATTRIBUTE,
  componentSelector,
  DRAGGING,
  DROP_PREVIEW,
  HOVERED_COMPONENT,
  SELECTED_COMPONENT,
  SELECTED_OUTLINE,
} from "@webforge/engine/puck-dom";
import type { MediaId, NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { heroPhoto } from "@webforge/test-utils";
import { boxOf, drag } from "./drag.js";
import { editor } from "./editor.js";
import { storedOwn, trustSources } from "./own-components.js";
import { CANVAS_AREA, CANVAS_FRAME } from "./selectors.js";
import { expect, type SiteFile, test } from "./test.js";

// A Gallery in *Row* (#1667): its strip scrolls on the canvas as on the site, so the outline, the
// bar and the drag follow a picture inside a box that scrolls, which no other component has.

/** The pictures on the page: more than twice what goes across. */
const PICTURES = 9;

/** A Gallery of `count` pictures, in *Row* or another layout, `p1` and on, those in `hidden` not published. */
const gallery = (count: number, hidden: readonly string[] = [], variant = "row"): NodeDoc =>
  testNode("Gallery", "work", {
    title: "Our work",
    variant,
    across: "4",
    images: Array.from({ length: count }, (_, at) => {
      const id = `p${at + 1}`;
      return testNode("GalleryImage", id, {
        image: { mediaId: "shop" },
        caption: `Number ${at + 1}`,
        ...(hidden.includes(id) ? { hidden: true } : {}),
      });
    }),
  });

/** A site with `content` at the end of its home page, and the picture the Gallery's have. */
const siteOf = (...content: readonly NodeDoc[]): SiteFile => ({
  name: "Row",
  build: (site, store) => {
    const media = "shop" as MediaId;
    site.pages[site.homePageId]?.doc.content.push(...content);
    const { hash } = store.putAsset({
      mediaId: media,
      data: heroPhoto(),
      mime: "image/jpeg",
      width: 1600,
      height: 1000,
      originalName: "Shop front.jpg",
    });
    site.media = {
      [media]: {
        id: media,
        hash,
        name: "shop-front",
        fileName: "Shop front.jpg",
        kind: "image",
        mimeType: "image/jpeg",
        width: 1600,
        height: 1000,
        alt: "Our shop front",
      },
    };
  },
});

test.use({ siteFile: siteOf(gallery(PICTURES)) });

/** The canvas at each scale people meet it: Fit in a small and a larger window, and 100%. */
const VIEWS = [
  { name: "Fit, 1366 × 768", width: 1366, height: 768, zoom: "fit" },
  { name: "Fit, 1500 × 900", width: 1500, height: 900, zoom: "fit" },
  { name: "100%", width: 1500, height: 900, zoom: "1" },
] as const;

const strip = (canvas: FrameLocator) => canvas.locator(".wf-picture-strip");
const picture = (canvas: FrameLocator, id: string) =>
  canvas.locator(
    `${componentSelector(id)}.site-gallery-image, ${componentSelector(id)} .site-gallery-image`,
  );

/** The pictures' ids in the row's order. */
const order = (canvas: FrameLocator) =>
  strip(canvas).evaluate(
    (row, attribute) =>
      [...row.querySelectorAll(`[${attribute}]`)].map((each) => each.getAttribute(attribute)),
    COMPONENT_ATTRIBUTE,
  );

/** How `overlay`'s outline lies on picture `id`, and whether the page scrolls sideways. */
const outlined = (canvas: FrameLocator, id: string, overlay: string) =>
  strip(canvas).evaluate(
    (row, { selector, overlaySelector, bar }) => {
      const doc = row.ownerDocument;
      const found = doc.querySelector(selector);
      const image = found?.matches("figure") ? found : found?.querySelector("figure");
      const outline = doc.querySelector(`${overlaySelector} .wf-outline`);
      const barBox = doc.querySelector(`${overlaySelector} ${bar}`)?.getBoundingClientRect();
      const root = doc.documentElement;
      const past = [...doc.body.querySelectorAll("*")]
        .filter(
          (each) =>
            !row.contains(each) && each.getBoundingClientRect().right > root.clientWidth + 0.5,
        )
        .map((each) => `${each.localName}.${each.getAttribute("class")}`);
      const wide =
        root.scrollWidth > root.clientWidth
          ? `the page scrolls sideways for ${past.join(", ")}; `
          : "";
      if (image === null || image === undefined) return `${wide}no picture`;
      const inside = row.getBoundingClientRect();
      const box = image.getBoundingClientRect();
      const left = Math.max(box.left, inside.left);
      const right = Math.min(box.right, inside.right);
      const drawn = outline?.getBoundingClientRect();
      const none = drawn === undefined || drawn.width === 0;
      if (right <= left) {
        const gone = none && (barBox === undefined || barBox.width === 0);
        return `${wide}${gone ? "out of view" : "drawn, though its picture is out of view"}`;
      }
      if (none) return `${wide}no outline`;
      const near = (a: number, b: number) => Math.abs(a - b) <= 1.5;
      return near(drawn.left, left) && near(drawn.right, right) && near(drawn.top, box.top)
        ? `${wide}on what shows`
        : `${wide}${Math.round(drawn.left)}–${Math.round(drawn.right)}, not ${Math.round(left)}–${Math.round(right)}`;
    },
    { selector: componentSelector(id), overlaySelector: overlay, bar: ACTION_BAR },
  );

/** Whether the whole of picture `id` shows in the row. */
const whole = (canvas: FrameLocator, id: string) =>
  strip(canvas).evaluate((row, selector) => {
    const found = row.ownerDocument.querySelector(selector);
    const image = found?.matches("figure") ? found : found?.querySelector("figure");
    if (image === null || image === undefined) return false;
    const inside = row.getBoundingClientRect();
    const box = image.getBoundingClientRect();
    return box.left >= inside.left - 1 && box.right <= inside.right + 1;
  }, componentSelector(id));

const scrolled = (canvas: FrameLocator) => strip(canvas).evaluate((row) => row.scrollLeft);
const scrollTo = (canvas: FrameLocator, left: number) =>
  strip(canvas).evaluate((row, to) => row.scrollTo({ left: to, behavior: "instant" }), left);

/** Opens the Gallery in Layers at `view`'s size and zoom, and gives its pictures' rows there. */
async function open(page: Page, view: (typeof VIEWS)[number]): Promise<Locator> {
  await page.setViewportSize({ width: view.width, height: view.height });
  const { canvas, left, layersRow, toolbar } = editor(page);
  await expect(picture(canvas, "p1").locator("img")).toBeVisible();
  await toolbar.getByRole("combobox", { name: "Zoom" }).selectOption(view.zoom);
  await (await layersRow("Gallery")).click();
  const rows = left.getByRole("treeitem", { name: /^Image/ });
  if ((await rows.count()) === 0) await page.keyboard.press("ArrowRight");
  await expect(rows).toHaveCount(PICTURES);
  return rows;
}
/** The strip's edge on `side`, as far as the canvas shows it: a zoomed page reaches under the panels. */
async function edge(page: Page, side: "left" | "right"): Promise<number> {
  const { canvas } = editor(page);
  const row = await boxOf(strip(canvas), "the row");
  const area = await boxOf(page.locator(CANVAS_AREA), "the canvas");
  const frame = await boxOf(page.locator(CANVAS_FRAME), "the page");
  return side === "left"
    ? Math.max(row.x, area.x, frame.x) + 14
    : Math.min(row.x + row.width, area.x + area.width, frame.x + frame.width) - 14;
}

for (const view of VIEWS) {
  test.describe(view.name, () => {
    test("the outline and the bar follow a picture as the row scrolls (#1667)", async ({
      page,
    }) => {
      const rows = await open(page, view);
      const { canvas } = editor(page);
      const selected = (id: string) => outlined(canvas, id, SELECTED_COMPONENT);

      // Chosen in Layers from out of view: brought in, the page no wider for it.
      await rows.nth(7).click();
      await expect.poll(() => whole(canvas, "p8")).toBe(true);
      await expect.poll(() => selected("p8")).toBe("on what shows");
      // Whole in view already: the row stays.
      const at = await scrolled(canvas);
      await rows.nth(6).click();
      await expect.poll(() => selected("p7")).toBe("on what shows");
      expect(await scrolled(canvas)).toBe(at);

      // Walked to with the keyboard, from the last that shows to the next.
      await rows.nth(0).click();
      await expect.poll(() => whole(canvas, "p1")).toBe(true);
      const bar = canvas.locator(`${SELECTED_COMPONENT} ${ACTION_BAR}`);
      await bar.getByRole("button", { name: "Move down" }).focus();
      for (const id of ["p2", "p3", "p4", "p5", "p6"]) {
        await page.keyboard.press("ControlOrMeta+ArrowRight");
        await expect.poll(() => selected(id)).toBe("on what shows");
        await expect.poll(() => whole(canvas, id)).toBe(true);
      }

      await rows.nth(0).click();
      await expect.poll(() => whole(canvas, "p1")).toBe(true);
      await scrollTo(canvas, 100);
      await expect.poll(() => selected("p1")).toBe("on what shows");
      await scrollTo(canvas, 900);
      await expect.poll(() => selected("p1")).toBe("out of view");
      await scrollTo(canvas, 60);
      await expect.poll(() => selected("p1")).toBe("on what shows");
      await expect(bar).toBeVisible();

      // Hovered, not selected: its outline follows too.
      await canvas.locator(componentSelector("p3")).hover();
      await expect.poll(() => outlined(canvas, "p3", HOVERED_COMPONENT)).toBe("on what shows");
      await scrollTo(canvas, 90);
      await expect.poll(() => outlined(canvas, "p3", HOVERED_COMPONENT)).toBe("on what shows");
      // The part of the next at the row's edge: its name is wider than it is.
      await scrollTo(canvas, 0);
      const [part, row] = [
        await boxOf(picture(canvas, "p5"), "the fifth picture"),
        await boxOf(strip(canvas), "the row"),
      ];
      if (part.x + 8 < (await edge(page, "right"))) {
        await page.mouse.move(part.x + 6, row.y + row.height / 3, { steps: 5 });
        await expect.poll(() => outlined(canvas, "p5", HOVERED_COMPONENT)).toBe("on what shows");
      }
    });

    test("a picture added, moved, duplicated, undone or redone is shown in the row (#1667)", async ({
      page,
    }) => {
      const rows = await open(page, view);
      const { canvas, addFromPanel, layersRow } = editor(page);
      const bar = canvas.locator(`${SELECTED_COMPONENT} ${ACTION_BAR}`);
      const shows = async (id: string) => {
        await expect.poll(() => whole(canvas, id)).toBe(true);
        await expect.poll(() => outlined(canvas, id, SELECTED_COMPONENT)).toBe("on what shows");
      };
      const START = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"];
      const MOVED = ["p1", "p2", "p3", "p5", "p6", "p7", "p4", "p8", "p9"];

      await rows.nth(3).click();
      await shows("p4");
      for (let step = 0; step < 2; step += 1) {
        await bar.getByRole("button", { name: "Move down" }).click();
      }
      await page.keyboard.press("ControlOrMeta+Alt+ArrowDown");
      await expect.poll(() => order(canvas)).toEqual(MOVED);
      await shows("p4");

      await scrollTo(canvas, 9999);
      for (let step = 0; step < 3; step += 1) await page.keyboard.press("ControlOrMeta+z");
      await expect.poll(() => order(canvas)).toEqual(START);
      await shows("p4");
      await scrollTo(canvas, 0);
      for (let step = 0; step < 3; step += 1) await page.keyboard.press("ControlOrMeta+Shift+z");
      await expect.poll(() => order(canvas)).toEqual(MOVED);
      await shows("p4");

      await bar.getByRole("button", { name: "Duplicate" }).click();
      await expect(rows).toHaveCount(PICTURES + 1);
      await shows((await order(canvas))[7] ?? "");

      // Added at the end, with the Gallery selected.
      await (await layersRow("Gallery")).click();
      await scrollTo(canvas, 0);
      await addFromPanel("Elements", "Image");
      await expect.poll(async () => (await order(canvas)).length).toBe(PICTURES + 2);
      await shows((await order(canvas)).at(-1) ?? "");
    });

    test("a picture is dragged along the row, which scrolls at both its edges (#1667)", async ({
      page,
    }) => {
      await open(page, view);
      const { canvas, left, undoSteps } = editor(page);
      // Every width the pictures are drawn at from here on.
      const widths = await strip(canvas).evaluateHandle((row) => {
        const seen = new Set<number>();
        const look = () => {
          for (const each of row.children) seen.add(Math.round((each as HTMLElement).offsetWidth));
          requestAnimationFrame(look);
        };
        look();
        return seen;
      });
      const third = async () => {
        const box = await boxOf(picture(canvas, "p3"), "the third picture");
        return { x: box.x + box.width * 0.7, y: box.y + box.height / 2 };
      };
      await drag(page, picture(canvas, "p1"), third, 0.5, 0.3, strip(canvas));
      await expect
        .poll(() => order(canvas))
        .toEqual(["p2", "p3", "p1", "p4", "p5", "p6", "p7", "p8", "p9"]);

      const from = await boxOf(picture(canvas, "p2"), "the second picture");
      const y = from.y + from.height * 0.3;
      await page.mouse.move(from.x + 60, y);
      await page.mouse.down();
      await page.mouse.move(from.x + 80, y + 6, { steps: 5 });
      let nudge = 0;
      /** Holds the picture at the row's edge on `side`, as a hand does, and gives its scroll. */
      const held = async (side: "left" | "right") => {
        nudge += 1;
        await page.mouse.move((await edge(page, side)) + (nudge % 3), y);
        return scrolled(canvas);
      };
      const furthest = await strip(canvas).evaluate((row) => row.scrollWidth - row.clientWidth);
      await page.mouse.move(await edge(page, "right"), y, { steps: 15 });
      await expect.poll(() => held("right")).toBeGreaterThan(furthest / 2);
      await expect(strip(canvas).locator(DROP_PREVIEW)).toHaveCount(1);
      await page.mouse.move(await edge(page, "left"), y, { steps: 15 });
      await expect.poll(() => held("left")).toBeLessThanOrEqual(1);
      await page.mouse.up();
      await expect(canvas.locator(DRAGGING)).toHaveCount(0);
      expect(await order(canvas)).toHaveLength(PICTURES);
      expect(await widths.evaluate((seen) => [...seen])).toHaveLength(1);

      // Each a step of its own, and the drop that put the picture back where it was, none.
      await left.getByRole("tab", { name: "Undo History" }).click();
      const moves = (await order(canvas))[0] === "p2" ? 1 : 2;
      await expect(undoSteps).toHaveCount(moves + 1);
    });
  });
}

test("the bar follows a caption being edited as the row scrolls (#1667)", async ({ page }) => {
  const rows = await open(page, VIEWS[2]);
  const { canvas } = editor(page);
  await rows.nth(1).click();
  await expect.poll(() => whole(canvas, "p2")).toBe(true);
  await picture(canvas, "p2").locator("figcaption").getByText("Number 2").click();
  await page.keyboard.type("!");
  const bar = canvas.locator(`${SELECTED_COMPONENT} ${ACTION_BAR}`);
  const offset = async () =>
    (await boxOf(bar, "the bar")).x - (await boxOf(picture(canvas, "p2"), "the picture")).x;
  await expect.poll(offset).toBeCloseTo(0, 0);
  await scrollTo(canvas, 40);
  await expect.poll(offset).toBeCloseTo(0, 0);
});

test.describe("four pictures shown of six", () => {
  test.use({ siteFile: siteOf(gallery(6, ["p2", "p5"])) });

  test("fill the row, as those hidden in Layers aren't in it (#1667)", async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    const { canvas } = editor(page);
    await expect(picture(canvas, "p1").locator("img")).toBeVisible();
    const share = async () => {
      const [row, first] = [
        await boxOf(strip(canvas), "the row"),
        await boxOf(picture(canvas, "p1"), "the first picture"),
      ];
      return row.width / first.width;
    };
    // Four and three spaces: with a part of a fifth, it would be more than 4.25.
    await expect.poll(share).toBeLessThan(4.24);
    expect(await share()).toBeGreaterThan(4);
  });
});

test.describe("in Grid", () => {
  test.use({ siteFile: siteOf(gallery(4, [], "grid")) });

  for (const view of VIEWS) {
    test(`the bar of the picture at the right edge doesn't widen the page, at ${view.name} (#1667)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: view.width, height: view.height });
      const { canvas, layersRow, left, toolbar } = editor(page);
      await expect(picture(canvas, "p4").locator("img")).toBeVisible();
      await toolbar.getByRole("combobox", { name: "Zoom" }).selectOption(view.zoom);
      await (await layersRow("Gallery")).click();
      const rows = left.getByRole("treeitem", { name: /^Image/ });
      if ((await rows.count()) === 0) await page.keyboard.press("ArrowRight");
      await rows.nth(3).click();
      await expect(canvas.locator(`${SELECTED_COMPONENT} ${ACTION_BAR}`)).toBeVisible();
      const sideways = await canvas.locator("body").evaluate((body) => {
        const root = body.ownerDocument.documentElement;
        return root.scrollWidth - root.clientWidth;
      });
      expect(sideways).toBeLessThanOrEqual(0);
    });
  }
});

/** One of the site's own, whose slides scroll smoothly in a box of its own. */
const SLIDER = storedOwn(
  "slider0000000000",
  "Slider",
  `return <div className="slides flex overflow-x-auto scroll-smooth">
    {[1, 2, 3].map((slide) => <p key={slide} className="w-full shrink-0 p-24">{title} {slide}</p>)}
  </div>;`,
);

test.describe("other boxes that scroll", () => {
  test.use({
    siteFile: {
      name: "Boxes",
      build: (site) => {
        site.components[SLIDER.id] = SLIDER;
        site.pages[site.homePageId]?.doc.content.unshift(
          testNode(SLIDER.type, "slider", { title: "Slide" }),
          testNode("Section", "boxed", {
            advanced: { className: "h-64 overflow-y-auto scroll-smooth" },
            content: Array.from({ length: 12 }, (_, at) =>
              testNode("Heading", `h${at + 1}`, { text: `Line ${at + 1}` }),
            ),
          }),
        );
      },
    },
  });

  test("have the outline on what shows, as they scroll smoothly (#1667)", async ({
    page,
    relaunch,
  }) => {
    await expect(editor(page).canvas.getByText("keep the code in “Slider”")).toBeVisible();
    await trustSources(page, [SLIDER.source]);
    const { page: again } = await relaunch();
    const { canvas, layersRow } = editor(again);
    const outline = canvas.locator(SELECTED_OUTLINE);
    /** How far the outline's top and bottom are from those of what shows of `target` in `box`. */
    const off = async (target: Locator, box: Locator) => {
      const [drawn, whole, around] = [
        await boxOf(outline, "the outline"),
        await boxOf(target, "the element"),
        await boxOf(box, "its box"),
      ];
      const top = Math.max(whole.y, around.y);
      const bottom = Math.min(whole.y + whole.height, around.y + around.height);
      return Math.max(Math.abs(drawn.y - top), Math.abs(drawn.y + drawn.height - bottom));
    };

    // The component, which holds its box: its own scroll moves nothing of it.
    const slides = canvas.locator(".slides");
    await expect(slides).toBeVisible();
    await (await layersRow("Slider")).click();
    await expect(outline).toBeVisible();
    const before = await boxOf(outline, "the outline");
    await slides.evaluate((box) => box.scrollBy({ left: box.clientWidth }));
    await expect
      .poll(() => slides.evaluate((box) => box.scrollLeft / box.clientWidth))
      .toBeCloseTo(1, 1);
    expect(await boxOf(outline, "the outline")).toEqual(before);

    // An element in a box that scrolls down, by a class of the site's own.
    const box = canvas.locator(".h-64.overflow-y-auto");
    const line = canvas.locator(componentSelector("h3"));
    await (await layersRow("Section")).click();
    const headings = editor(again).left.getByRole("treeitem", { name: /^Heading/ });
    for (const [at, key] of ["ArrowDown", "ArrowRight", "ArrowRight"].entries()) {
      await again.keyboard.press(`ControlOrMeta+${key}`);
      await expect(headings.nth(at)).toHaveAttribute("aria-selected", "true");
    }
    await expect.poll(() => off(line, box)).toBeLessThanOrEqual(1.5);
    await box.evaluate((each) => each.scrollBy({ top: 60 }));
    await expect.poll(() => box.evaluate((each) => each.scrollTop)).toBeGreaterThan(50);
    await expect.poll(() => off(line, box)).toBeLessThanOrEqual(1.5);
  });
});
