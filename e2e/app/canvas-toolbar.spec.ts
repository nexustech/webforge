import type { Page } from "@playwright/test";
import { CANVAS_INNER, CANVAS_ROOT, SELECTED_COMPONENT } from "@webforge/engine/puck-dom";
import { clickOnCanvas, settledFit, sizeReadout } from "./canvas-click.js";
import { editor } from "./editor.js";
import { openBothColumns } from "./fits.js";
import type { WebforgeApp } from "./launch.js";
import { CANVAS_FRAME, LEFT_PANELS, RIGHT_PANELS } from "./selectors.js";
import { expect, test } from "./test.js";

// The canvas toolbar (1.15, F-ED-8): device views, a custom width and the page shown, none of
// them an undo step (U6).

let page: Page;

// The fixture's window (test.ts), its app launched and closed for each test, the canvas waited for:
// the page's markup shows before its styles, under a cover that takes the clicks (#1101).
test.beforeEach(async ({ page: window }) => {
  page = window;
  // Undo History is the left column's second tab, after Add.
  await page
    .getByRole("region", { name: LEFT_PANELS })
    .getByRole("tab", { name: "Undo History" })
    .click();
  await expect(canvas().locator("h1")).toHaveText("Welcome to our business");
});

const canvas = () => editor(page).canvas;
const toolbar = () => page.getByRole("toolbar", { name: "Canvas" });
/** The page's width inside the canvas, in CSS pixels, whatever the zoom. */
const pageWidth = () =>
  canvas()
    .locator("body")
    .evaluate((body) => body.ownerDocument.documentElement.clientWidth);
const steps = () => editor(page).undoSteps;

/** The size readout, a button that lists the devices. */
const readout = () => toolbar().getByRole("button", { name: /^Page size/ });
/** The size readout's text, "1600 × 640 @ 100%". */
const size = () => sizeReadout(page);

/**
 * Sets `app`'s window's content to `width` × 900 and waits until the editor's page has that size. The
 * canvas lays out again after that: a check of the page's width must tell the new layout from the
 * one before, which on a busy computer is still there for a while (#1084), as
 * {@link desktopWidth} does. Both side columns open, as they were measured before a narrow window
 * folded the left (#1742).
 */
async function windowWidth(app: WebforgeApp, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
  await app.evaluate(
    ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setContentSize(size, 900),
    width,
  );
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
  await openBothColumns(page);
}

/**
 * The room Desktop fills (PH2-18), measured as the engine measures it (`puck-overrides.tsx`): the
 * width of the canvas's inner box less its padding and borders. With whether that box scrolls, and
 * the width of the page's frame.
 */
const room = () =>
  page.evaluate(
    ({ selector, frameAt }) => {
      const inner = document.querySelector<HTMLElement>(selector);
      const frame = document.querySelector<HTMLIFrameElement>(frameAt);
      if (inner === null) return null;
      const style = getComputedStyle(inner);
      const px = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0;
      return {
        width:
          inner.getBoundingClientRect().width -
          px("padding-left") -
          px("padding-right") -
          px("border-left-width") -
          px("border-right-width"),
        scrolls: inner.scrollHeight > inner.clientHeight,
        frameWidth: frame?.contentWindow?.innerWidth,
      };
    },
    { selector: CANVAS_INNER, frameAt: CANVAS_FRAME },
  );

/**
 * How the page's frame sits in the room: "fills" when it fills it, to a pixel (Desktop takes its
 * whole pixels), or else the two widths. Not yet while the frame still has the width of the window
 * before it last changed, wider (#1084) or narrower (#1108): the layout after a resize comes a
 * moment later.
 */
const frameFit = async (): Promise<string> => {
  const measured = await room();
  if (measured === null) return "no canvas";
  const { width, frameWidth } = measured;
  if (frameWidth === undefined) return `room ${width} px, no frame`;
  return Math.abs(width - frameWidth) <= 1 ? "fills" : `room ${width} px, frame ${frameWidth} px`;
};

/** Whether the page's frame fills the room ({@link frameFit}). */
const frameFills = async () => (await frameFit()) === "fills";

/**
 * The page's width once Desktop fills the canvas at 100% (PH2-18): its frame fills the room, and
 * the readout and the page agree. A width taken before then can be the window's before it last
 * changed: on a 3440 px screen, the maximised window's 2910 px (#1084), or after the window grows,
 * the smaller window's (#1108).
 */
async function desktopWidth(): Promise<number> {
  await expect
    .poll(async () => {
      const width = await pageWidth();
      const shown = await size();
      return (await frameFills()) && shown.startsWith(`${width} × `) && shown.endsWith(" @ 100%");
    })
    .toBe(true);
  return pageWidth();
}

test("switches device views and widths at once, without undo steps", async ({ app }) => {
  // Wide enough for the width box, which a narrower toolbar moves into its View menu (#1008).
  await windowWidth(app, 1600);
  // Desktop fills the canvas (PH2-18), never under the desktop layout's 1024 px.
  await expect.poll(pageWidth).toBeGreaterThanOrEqual(1024);

  await toolbar().getByRole("radio", { name: "Mobile" }).click();
  await expect.poll(pageWidth).toBe(375);
  await expect(toolbar().getByRole("spinbutton", { name: "Canvas width in pixels" })).toHaveValue(
    "375",
  );

  const width = toolbar().getByRole("spinbutton", { name: "Canvas width in pixels" });
  await width.fill("900");
  await width.press("Enter");
  await expect.poll(pageWidth).toBe(900);
  await expect(toolbar().getByRole("radio", { name: "Desktop" })).toHaveAttribute(
    "aria-checked",
    "false",
  );

  await toolbar().getByRole("combobox", { name: "Page shown" }).selectOption("Page not found");
  await expect(canvas().locator("h1")).toHaveText("Sorry, this page doesn't exist");

  await expect(steps()).toHaveText(["Opened page"]);
});

test("zooms the canvas and shows the size and scale, back to Fit when the view changes", async () => {
  const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
  // Once the canvas has measured the page and the editor's layout has settled: a zoom chosen
  // before then goes back to Fit as the canvas column changes size (#1806).
  expect(await settledFit(page)).toMatch(/^\d{4} × \d+ @ \d+%$/);

  // Smaller than Fit, so the page never overflows the canvas and makes it fit again.
  await zoom.selectOption("25%");
  await expect.poll(size).toMatch(/^\d{4} × \d+ @ 25%$/);
  await expect(zoom).toHaveValue("0.25");

  // Another view fits the page again.
  await toolbar().getByRole("radio", { name: "Tablet" }).click();
  await expect.poll(size).toMatch(/^768 × \d+ @ \d+%$/);
  await expect(zoom).toHaveValue("fit");
  await expect(steps()).toHaveText(["Opened page"]);
});

test("a device view fits a zoom the canvas showed already, and a zoom chosen just after it stays (#1905)", async ({
  app,
}) => {
  const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
  // Room for Mobile at 100% at Fit, but not for Tablet (at 960 px, Fit shows Mobile at 94%).
  await windowWidth(app, 1366);
  await toolbar().getByRole("radio", { name: "Mobile" }).click();
  expect(await settledFit(page)).toMatch(/^375 × \d+ @ 100%$/);

  // 100%, which the canvas shows already, then at once another device view: it fits the page.
  await zoom.selectOption("1");
  await toolbar().getByRole("radio", { name: "Tablet" }).click();
  await zoomStays("fit");
  await expect.poll(size).toMatch(/^768 × \d+ @ [1-9]\d%$/);

  // The other order: a device view, then at once a zoom. The zoom stays, and is what's shown.
  await toolbar().getByRole("radio", { name: "Mobile" }).click();
  await zoom.selectOption("1.5");
  await zoomStays("1.5");
  await expect.poll(size).toMatch(/^375 × \d+ @ 150%$/);
  await expect(steps()).toHaveText(["Opened page"]);
});

/**
 * Waits until the Zoom box has said `value` five times in a row, a quarter of a second apart: a
 * zoom that stays, not one the canvas is about to fit again.
 */
async function zoomStays(value: string): Promise<void> {
  const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
  const seen: string[] = [];
  await expect
    .poll(
      async () => {
        seen.push(await zoom.inputValue());
        return seen.slice(-5);
      },
      { intervals: [250], timeout: 5_000 },
    )
    .toEqual(Array.from({ length: 5 }, () => value));
}

test("keeps a zoom above Fit, though the page then overflows the canvas (#134)", async ({
  app,
}) => {
  // A 1280 × 800 window, so Fit is well under 150% (on a large screen it might not be).
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setBounds({ x: 40, y: 40, width: 1280, height: 800 }),
  );
  const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
  // Desktop is 1024 px at least, wider than this window's canvas: Fit zooms it out. Once Fit has
  // settled at this window's size (#1806).
  expect(await settledFit(page)).toMatch(/@ [1-9]?\d%$/);

  await zoom.selectOption("150%");

  await expect.poll(size).toMatch(/^\d{4} × \d+ @ 150%$/);
  // The scrollbars the overflow adds don't make the canvas fit the page again: the zoom stays at
  // 150% for five samples over a second.
  await zoomStays("1.5");
});

/**
 * Whether the page's left and right edges are in the canvas's view, with the canvas scrolled fully
 * to the `scrolled` side first (#1829). A pixel's rounding either way counts as in view.
 */
function pageEdges(scrolled: "left" | "right") {
  return page.evaluate(
    ({ selector, frameAt, side }) => {
      const scroller = document.querySelector<HTMLElement>(selector)?.parentElement;
      const frame = document.querySelector<HTMLIFrameElement>(frameAt);
      if (scroller === null || scroller === undefined || frame === null) return null;
      scroller.scrollLeft = side === "left" ? 0 : scroller.scrollWidth;
      const view = scroller.getBoundingClientRect();
      const viewLeft = view.left + scroller.clientLeft;
      const viewRight = viewLeft + scroller.clientWidth;
      const box = frame.getBoundingClientRect();
      const seen = (x: number) =>
        x >= viewLeft - 1 && x <= viewRight + 1 ? "in view" : "out of view";
      return { left: seen(box.left), right: seen(box.right) };
    },
    { selector: CANVAS_INNER, frameAt: CANVAS_FRAME, side: scrolled },
  );
}

/** How far the page's middle is from the canvas's, in pixels, as shown now. */
function middleOffset() {
  return page.evaluate(
    ({ selector, frameAt }) => {
      const scroller = document.querySelector<HTMLElement>(selector)?.parentElement;
      const frame = document.querySelector<HTMLIFrameElement>(frameAt);
      if (scroller === null || scroller === undefined || frame === null) return null;
      const view = scroller.getBoundingClientRect();
      const box = frame.getBoundingClientRect();
      return Math.round(
        box.left + box.width / 2 - (view.left + scroller.clientLeft + scroller.clientWidth / 2),
      );
    },
    { selector: CANVAS_INNER, frameAt: CANVAS_FRAME },
  );
}

/** The page's `left` on the canvas: "0px" when it's drawn from the canvas's left edge (#1829). */
const pageLeft = () =>
  page.evaluate(
    (selector) => document.querySelector<HTMLElement>(selector)?.style.left ?? null,
    CANVAS_ROOT,
  );

/** Whether the page is drawn from the canvas's left edge (#1829), not centred. */
const anchoredLeft = async () => (await pageLeft()) === "0px";

test("keeps a chosen zoom as the window, the panels and the interface zoom change; Fit follows them (#1817)", async ({
  app,
}) => {
  const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
  await windowWidth(app, 1280);
  await settledFit(page);
  await zoom.selectOption("200%");
  await expect.poll(size).toMatch(/@ 200%$/);
  // The canvas's frame reaches the zoom chosen, as the reveal after a zoom waits for it (#1843):
  // its width on screen over its own. A mismatch would leave every reveal a second late (#1769).
  await expect
    .poll(() =>
      page.evaluate((frameAt) => {
        const frame = document.querySelector<HTMLElement>(frameAt);
        return frame === null ? 0 : frame.getBoundingClientRect().width / frame.offsetWidth;
      }, CANVAS_FRAME),
    )
    .toBeCloseTo(2, 2);
  // From Fit, the page was centred: the zoom keeps its middle in view, as before (#1829), to within
  // the canvas's scrollbar and rounding.
  await expect.poll(async () => Math.abs((await middleOffset()) ?? 999)).toBeLessThanOrEqual(10);

  // The window: narrower, and wider than Desktop's 1024 px, where Desktop takes the room.
  await windowWidth(app, 1100);
  await zoomStays("2");
  await windowWidth(app, 1600);
  await zoomStays("2");
  await expect.poll(size).toMatch(/@ 200%$/);
  // The left panels hidden and shown again.
  const leftPanels = page.getByRole("button", { name: "Show or Hide Left Panels" });
  await leftPanels.click();
  await zoomStays("2");
  await leftPanels.click();
  await zoomStays("2");
  // The interface zoom, which changes the canvas's room too.
  await page.keyboard.press("ControlOrMeta+Alt+Equal");
  await zoomStays("2");
  await page.keyboard.press("ControlOrMeta+Alt+0");
  await zoomStays("2");
  // The narrowest window, where 200% (2048 px of page) overflows the canvas: it scrolls sideways,
  // as a zoom above Fit may (#134), to both of the page's edges (#1829).
  await windowWidth(app, 960);
  await zoomStays("2");
  await expect.poll(size).toMatch(/@ 200%$/);
  expect(await pageEdges("left")).toEqual({ left: "in view", right: "out of view" });
  expect(await pageEdges("right")).toEqual({ left: "out of view", right: "in view" });

  // Fit follows the canvas's size: a wider window fits the page at a larger scale.
  await zoom.selectOption("fit");
  const narrow = await settledFit(page);
  await windowWidth(app, 1100);
  await expect.poll(size).not.toBe(narrow);
  await expect(zoom).toHaveValue("fit");
});

test("starts Mobile at 150% from the canvas's left edge only once it's too wide to centre, and keeps it (#1829)", async ({
  app,
}) => {
  const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
  await toolbar().getByRole("radio", { name: "Mobile" }).click();
  await windowWidth(app, 1400);
  await settledFit(page);
  await zoom.selectOption("150%");
  await expect.poll(size).toMatch(/^375 × \d+ @ 150%$/);
  // 562 px of page: centred while the canvas has the room, from its left edge once it hasn't, and
  // never back and forth as the scrollbar that brings takes room (#134's trap).
  const seen: boolean[] = [];
  for (const width of [1300, 1250, 1200, 1150, 1100, 1050, 1000]) {
    await windowWidth(app, width);
    await zoomStays("1.5");
    const samples: boolean[] = [];
    await expect
      .poll(
        async () => {
          samples.push(await anchoredLeft());
          return samples.length >= 4 && samples.slice(-4).every((each) => each === samples.at(-1));
        },
        { intervals: [250], timeout: 5_000 },
      )
      .toBe(true);
    seen.push(samples.at(-1) === true);
  }
  // Centred at first, then from the left: one switch.
  expect(seen.at(0)).toBe(false);
  expect(seen.at(-1)).toBe(true);
  expect(seen.filter((each, index) => index > 0 && each !== seen[index - 1])).toHaveLength(1);
  expect(await pageEdges("left")).toEqual({ left: "in view", right: "out of view" });
  // Mobile at 200% (750 px) in the narrowest window: from the left, both edges within reach.
  await zoom.selectOption("200%");
  await windowWidth(app, 960);
  await zoomStays("2");
  expect(await pageEdges("left")).toEqual({ left: "in view", right: "out of view" });
  expect(await pageEdges("right")).toEqual({ left: "out of view", right: "in view" });
});

test("centres Mobile at 150% again once the canvas grows to have the room (#1834)", async ({
  app,
}) => {
  const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
  await toolbar().getByRole("radio", { name: "Mobile" }).click();
  await windowWidth(app, 1000);
  await settledFit(page);
  await zoom.selectOption("150%");
  await expect.poll(size).toMatch(/^375 × \d+ @ 150%$/);
  await zoomStays("1.5");
  // Too wide to centre in a 1000 px window: from the left (#1829).
  await expect.poll(pageLeft).toBe("0px");

  // A wider window gives the canvas the room again: the page is centred, nothing else having drawn
  // the canvas again.
  await windowWidth(app, 1300);
  await zoomStays("1.5");
  await expect.poll(pageLeft).not.toBe("0px");
  await expect.poll(async () => Math.abs((await middleOffset()) ?? 999)).toBeLessThanOrEqual(10);
});

/**
 * Where the selected element is across the canvas's view (#1834): "in view" when its left edge
 * shows, "partly" when only some of it does, "out of view" when none of it does. A pixel's rounding
 * either way counts as in view.
 */
function selectedSideways() {
  return page.evaluate(
    ({ inner, frameAt, selected }) => {
      const scroller = document.querySelector<HTMLElement>(inner)?.parentElement;
      const frame = document.querySelector<HTMLIFrameElement>(frameAt);
      const box = frame?.contentDocument?.querySelector(selected)?.getBoundingClientRect();
      if (scroller === null || scroller === undefined || frame === null || box === undefined) {
        return "nothing selected";
      }
      const shown = frame.getBoundingClientRect();
      const zoom = shown.width / frame.offsetWidth;
      const view = scroller.getBoundingClientRect();
      const viewLeft = view.left + scroller.clientLeft;
      const viewRight = viewLeft + scroller.clientWidth;
      const left = shown.left + box.left * zoom;
      const right = shown.left + box.right * zoom;
      if (left >= viewLeft - 1 && left <= viewRight + 1) return "in view";
      return right > viewLeft && left < viewRight ? "partly" : "out of view";
    },
    { inner: CANVAS_INNER, frameAt: CANVAS_FRAME, selected: SELECTED_COMPONENT },
  );
}

/**
 * Adds Columns of three to the page, in `app`'s window at 960 px and Fit: each column about a third of the
 * page wide, narrow enough to be out of the canvas's view at 200% (#1834).
 */
async function threeColumns(app: WebforgeApp): Promise<void> {
  await windowWidth(app, 960);
  const left = page.getByRole("region", { name: LEFT_PANELS });
  await left.getByRole("tab", { name: "Add", exact: true }).click();
  await left.getByRole("tab", { name: "Elements" }).click();
  await left.getByRole("button", { name: "Columns", exact: true }).click();
  await page
    .getByRole("toolbar", { name: "Selected element" })
    .getByRole("button", { name: "Add column" })
    .click();
  await expect(canvas().locator(".site-column")).toHaveCount(3);
  await left.getByRole("tab", { name: "Layers" }).click();
  await settledFit(page);
}

/** Selects the `index`th Column (from 0) from Layers. */
async function selectColumn(index: number): Promise<void> {
  await page
    .getByRole("region", { name: LEFT_PANELS })
    .getByRole("tree", { name: "Layers" })
    .getByRole("treeitem", { name: /^Column(?!s)/ })
    .nth(index)
    .click();
}

test("scrolls sideways to an element selected from Layers at the page's right side, at 200% (#1834)", async ({
  app,
}) => {
  await threeColumns(app);
  // At Fit the page fits: nothing to scroll.
  await selectColumn(2);
  expect(await selectedSideways()).toBe("in view");

  await toolbar().getByRole("combobox", { name: "Zoom" }).selectOption("200%");
  await zoomStays("2");
  // Scrolled to the page's left edge, as the owner might have left it: the last column is far off
  // to the right.
  await selectColumn(0);
  await pageEdges("left");
  await selectColumn(2);
  await expect.poll(selectedSideways).toBe("in view");
  // Back to the first, at the left: the canvas scrolls back to it.
  await selectColumn(0);
  await expect.poll(selectedSideways).toBe("in view");
});

test("a zoom keeps its middle, then brings back a selection it left out of view, just far enough (#1834)", async ({
  app,
}) => {
  await threeColumns(app);
  const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
  // The middle column, in view at 200% around the page's middle: only the middle is kept (#1829).
  await selectColumn(1);
  await zoom.selectOption("200%");
  await zoomStays("2");
  await expect.poll(async () => Math.abs((await middleOffset()) ?? 999)).toBeLessThanOrEqual(10);
  expect(await selectedSideways()).not.toBe("out of view");

  // The first column, out of view at 200% around the page's middle: brought back in, its left edge
  // showing, not centred.
  await zoom.selectOption("fit");
  await settledFit(page);
  await selectColumn(0);
  await zoom.selectOption("200%");
  await zoomStays("2");
  await expect.poll(selectedSideways).toBe("in view");
  expect(await middleOffset()).toBeGreaterThan(100);
  // With nothing selected the zoom keeps the middle only: the #1817 test above.
});

test("fills the canvas in Desktop view as the window grows and shrinks, and keeps fixed widths (PH2-18)", async ({
  app,
}) => {
  const width = toolbar().getByRole("spinbutton", { name: "Canvas width in pixels" });

  await windowWidth(app, 1800);
  const wide = await desktopWidth();
  expect(wide).toBeGreaterThan(1100);
  await expect(width).toHaveValue(String(wide));

  await windowWidth(app, 2200);
  expect(await desktopWidth()).toBeGreaterThan(wide);

  // A window narrower than the desktop layout: Desktop stays 1024 px, zoomed out to fit.
  await windowWidth(app, 1100);
  await expect.poll(pageWidth).toBe(1024);
  await expect.poll(size).toMatch(/^1024 × [0-9]+ @ [1-9][0-9]%$/);

  // A fixed width from the size menu keeps its width as the window changes.
  await readout().click();
  await page.getByRole("menuitem", { name: "Desktop (1440)" }).click();
  await expect.poll(pageWidth).toBe(1440);
  await windowWidth(app, 2200);
  await expect.poll(size).toMatch(/^1440 × [0-9]+ @ [0-9]+%$/);
  expect(await pageWidth()).toBe(1440);
  await expect(steps()).toHaveText(["Opened page"]);
});

test("lays a long page out in Desktop view without overflowing sideways, its scrollbar inside the frame (PH2-18)", async ({
  app,
}) => {
  // Long enough to scroll: four Heroes after the starter page's own section.
  const left = page.getByRole("region", { name: LEFT_PANELS });
  await left.getByRole("tab", { name: "Add", exact: true }).click();
  await left.getByRole("tab", { name: "Sections" }).click();
  for (let hero = 0; hero < 4; hero += 1) {
    await left
      .getByRole("list", { name: "All sections" })
      .getByRole("button", { name: "Hero" })
      .click();
  }
  // Wide enough for a page wider than Desktop's least, 1024 px, beside two 300 px columns (#1007).
  await windowWidth(app, 1800);
  // Its scrollbar is inside the frame, so the readout counts 15 px more than the page has: the
  // frame filling the room tells the new layout from the old (#1084, #1108).
  await expect.poll(frameFit).toBe("fills");
  await expect.poll(pageWidth).toBeGreaterThan(1100);

  const frame = await canvas()
    .locator("body")
    .evaluate((body) => {
      const root = body.ownerDocument.documentElement;
      return {
        scrolls: root.scrollHeight > root.clientHeight,
        overflowsSideways: root.scrollWidth > root.clientWidth,
        width: body.ownerDocument.defaultView?.innerWidth ?? 0,
      };
    });
  // The frame scrolls itself, like a browser window; nothing spills sideways.
  expect(frame).toMatchObject({ scrolls: true, overflowsSideways: false });
  // The box Desktop measures never scrolls, so its room, and the page's width, stay put.
  const measured = await room();
  expect(measured?.scrolls).toBe(false);
  // Desktop takes the room's whole pixels: a fractional box can round one either way.
  expect(Math.abs((measured?.width ?? 0) - frame.width)).toBeLessThanOrEqual(1);
  await expect.poll(size).toMatch(new RegExp(`^${frame.width} × [0-9]+ @ 100%$`));
});

test("keeps Desktop, Tablet and Mobile in view in the smallest windows, the rest in its View menu (#1008)", async ({
  app,
}) => {
  /** What of the toolbar is cut off: controls past its edges, or content wider than it. */
  const cutOff = () =>
    toolbar().evaluate((bar) => {
      const box = bar.getBoundingClientRect();
      const controls = [...bar.querySelectorAll<HTMLElement>("button, select, input")].filter(
        (control) => {
          const { left, right } = control.getBoundingClientRect();
          return left < box.left - 1 || right > box.right + 1;
        },
      );
      return [
        ...(bar.scrollWidth > bar.clientWidth + 1
          ? [`${bar.scrollWidth} > ${bar.clientWidth}`]
          : []),
        ...controls.map((control) => control.getAttribute("aria-label") ?? control.tagName),
      ];
    });
  for (const [width, height] of [
    [960, 600],
    [1024, 768],
  ] as const) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setContentSize(...size),
      [width, height] as const,
    );
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
    await openBothColumns(page);
    await expect.poll(cutOff, `at ${width} px`).toEqual([]);
    // The page picker shows its page whole, "My site", with both side columns open (#1769): at
    // the toolbar's last fold it takes the room left, not less. Its text has no box of its own,
    // so its room (less its padding, edge and arrow, 36 px) is measured against the title's width.
    const picker = toolbar().getByRole("combobox", { name: "Page shown" });
    const fits = await picker.evaluate((select: HTMLSelectElement) => {
      const context = document.createElement("canvas").getContext("2d");
      if (context === null) return "nothing to measure with";
      context.font = getComputedStyle(select).font;
      const title = select.selectedOptions[0]?.textContent ?? "";
      const text = Math.ceil(context.measureText(title).width);
      const room = select.offsetWidth - 36;
      return room >= text ? "whole" : `"${title}" (${text} px) in ${room} px`;
    });
    expect(fits, `the page picker at ${width} px`).toBe("whole");
    if (width === 960) {
      // At the last fold, the View menu's button is an icon, still named View, its name in a
      // tooltip, to leave the page's name its room (#1769).
      const view = toolbar().getByRole("button", { name: "View", exact: true });
      await expect(view).toHaveText("");
      await view.hover();
      await expect(page.getByRole("tooltip")).toHaveText("View");
      await page.mouse.move(0, 0);
    }
    // The zoom box shows its value, not a bare arrow.
    const zoom = toolbar().getByRole("combobox", { name: "Zoom" });
    expect((await zoom.boundingBox())?.width).toBeGreaterThan(60);
    await expect(zoom.locator("option:checked")).toHaveText(/^Fit \(\d+%\)$/);
    for (const device of ["Mobile", "Tablet", "Desktop"]) {
      await toolbar().getByRole("radio", { name: device }).click();
      await expect(toolbar().getByRole("radio", { name: device })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    }
  }

  // What has no room is in the View menu: zoom in, and a width of the person's own.
  await toolbar().getByRole("button", { name: "View" }).click();
  await page.getByRole("menuitem", { name: "Canvas Width…" }).click();
  const dialog = page.getByRole("dialog", { name: "Canvas width" });
  await dialog.getByRole("spinbutton", { name: "Width in pixels" }).fill("900");
  await dialog.getByRole("button", { name: "Show Width" }).click();
  await expect.poll(pageWidth).toBe(900);
  await expect(steps()).toHaveText(["Opened page"]);
});

test("selects a section from a click in its padding when Desktop is zoomed out (F-ED-3, PH2-18)", async ({
  app,
}) => {
  // A window too narrow for the desktop layout: Desktop stays 1024 px and the canvas zooms out.
  await windowWidth(app, 1100);
  await expect.poll(size).toMatch(/^1024 × [0-9]+ @ [1-9][0-9]%$/);
  const right = page.getByRole("region", { name: RIGHT_PANELS });
  await right.getByRole("tab", { name: "Edit", exact: true }).click();

  // As a person clicks: on the screen, into the section's bottom padding (8 of its own pixels in),
  // once the canvas has finished zooming (Puck animates it): where it is, not where it was.
  const section = canvas().locator(".site-section").first();
  const boxes: string[] = [];
  await expect
    .poll(
      async () => {
        boxes.push(JSON.stringify(await section.boundingBox()));
        return boxes.length >= 3 && boxes.slice(-3).every((box) => box === boxes.at(-1));
      },
      { intervals: [100] },
    )
    .toBe(true);
  const box = await section.boundingBox();
  if (box === null) throw new Error("Section not visible");
  const height = await section.evaluate((element) => element.getBoundingClientRect().height);
  const scale = box.height / height;
  expect(scale).toBeLessThan(1);
  await page.mouse.click(box.x + 10 * scale, box.y + box.height - 8 * scale);

  await expect(right.getByRole("heading", { name: "Section", exact: true })).toBeVisible();
});

/** The canvas's scale, from the size readout ("1280 × 900 @ 50%"). */
async function zoom(): Promise<number> {
  const readout = await toolbar()
    .getByRole("button", { name: /^Page size/ })
    .textContent();
  return Number(/@ (\d+)%/.exec(readout ?? "")?.[1] ?? "100") / 100;
}

test("drags the canvas's edge to a width that snaps to Tablet, without an undo step (F-ED-25)", async () => {
  const before = await steps().count();
  await toolbar().getByRole("radio", { name: "Mobile" }).click();
  await expect.poll(pageWidth).toBe(375);
  const edge = page.getByRole("separator", { name: "Canvas width, right edge" });
  const box = await edge.boundingBox();
  if (box === null) throw new Error("No edge handle");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  // To 760 wide, which snaps to Tablet (768): the centred canvas's edge moves half the change.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + ((760 - 375) / 2) * (await zoom()), y, { steps: 5 });
  await expect(page.getByText("768 px · Tablet")).toBeVisible();
  await page.mouse.up();

  await expect.poll(pageWidth).toBe(768);
  await expect(toolbar().getByRole("radio", { name: "Tablet" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(steps()).toHaveCount(before);
});

test("keeps a device the person added, after a restart (F-ED-25)", async ({ relaunch }) => {
  // Three launches and closes of the app: on a busy machine each takes tens of seconds (#518).
  test.slow();
  // Started again on the test's user data (test.ts), its window waited for, as each restart below.
  page = (await relaunch()).page;
  await toolbar()
    .getByRole("button", { name: /^Page size|^Devices$/ })
    .click();
  await page.getByRole("menuitem", { name: "Add Device…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a device" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Kiosk");
  await dialog.getByRole("spinbutton", { name: "Width in pixels" }).fill("1080");
  await dialog.getByRole("spinbutton", { name: "Height in pixels" }).fill("1920");
  await dialog.getByRole("button", { name: "Add Device" }).click();
  await expect.poll(pageWidth).toBe(1080);

  page = (await relaunch()).page;
  await toolbar()
    .getByRole("button", { name: /^Page size|^Devices$/ })
    .click();
  await page.getByRole("menuitem", { name: "Kiosk (1080 × 1920)" }).click();
  await expect.poll(pageWidth).toBe(1080);
  // Rotated: its height as the width.
  await toolbar().getByRole("button", { name: "Rotate" }).click();
  await expect.poll(pageWidth).toBe(1920);
});

test("shows the Header's mobile menu open in the Mobile view, as a preview only (UX-26)", async () => {
  const menu = canvas().locator("details[data-wf-menu]");
  const selected = page.getByRole("toolbar", { name: "Selected element" });
  // The shared Header isn't in Layers: it's selected on the canvas, where Puck's overlay takes the click.
  await clickOnCanvas(canvas().locator(".site-header"), { position: { x: 400, y: 10 } });
  await expect(
    page.getByRole("navigation", { name: "Where the selection is" }).getByRole("button", {
      name: "Header",
    }),
  ).toBeVisible();
  // Wide screens have no small-screen menu to preview: its toolbar, on the breadcrumb line
  // (UI5b), shows nothing.
  await expect(selected.getByRole("button", { name: "Show mobile menu" })).toHaveCount(0);

  await toolbar().getByRole("radio", { name: "Mobile" }).click();
  await selected.getByRole("button", { name: "Show mobile menu" }).click();
  await expect(menu).toHaveAttribute("open", "");
  await expect(menu).toHaveAttribute("data-webforge-preview", "mobile-menu");
  // Its links show, to see and select them.
  await expect(menu.getByRole("link").first()).toBeVisible();

  await selected.getByRole("button", { name: "Show mobile menu" }).click();
  await expect(menu).not.toHaveAttribute("open");
  // A view aid, never a change to the site.
  await expect(steps()).toHaveText(["Opened page"]);
});
