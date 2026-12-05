import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Locator, type Page, test } from "@playwright/test";
import { CANVAS_INNER, drawnHintBox, GRIPS_HELD } from "@webforge/engine/puck-dom";
import { createSite } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { settledFit, sizeReadout } from "./canvas-click.js";
import { dontPublish } from "./dont-publish.js";
import { openBothColumns, sizeWindow } from "./fits.js";
import { launchDesktopApp, waitForCanvas } from "./launch.js";
import { settled } from "./settled.js";

// The editor's marks on the canvas, at any zoom (#1789, UI rules §8.2 and §8.4): a hint is drawn at
// 11 px on screen or more without moving the page, and the selection's spacing grips cover none of
// the hint or of the section's text, all inside the page. A side too thin for its grip moves it
// outside the edge, or, at the page's edge, onto the edge, where at Fit in a small window it may
// cover 1 px of the text (coordinator, 1 Dec 2026), never more. A section's floating + covers none of
// its text or hint, nor the next section's (#1826).

let app: ElectronApplication | undefined;
let page: Page;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

const canvas = () => page.frameLocator(".editor__canvas iframe");
const left = () => page.getByRole("region", { name: "Left panels" });
const panel = () => page.getByRole("region", { name: "Right panels" });

/** A box in the canvas page's own pixels, from the top of the page. */
type Box = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

/** What the canvas draws for the selected section, and the hint in it if any, in page pixels. */
type Marks = {
  /** The page's zoom: its size on screen over its own. */
  readonly zoom: number;
  /** The hint's text size, as drawn over its slot, and where; none without a hint. */
  readonly hint?: { readonly size: number; readonly box: Box };
  /** The boxes of the section's text, line by line (its hint's slot among them). */
  readonly text: readonly Box[];
  /** The grips' targets (#1821). */
  readonly grips: readonly { readonly name: string; readonly box: Box }[];
  /** The floating + on the section's bottom edge, where shown. */
  readonly add?: Box;
  /** The boxes of the next section's text, line by line, which the + mustn't cover either (#1826). */
  readonly below: readonly Box[];
  /** The page's width. */
  readonly width: number;
  /** The section's height: it grows if its hint lays the page out at its drawn size. */
  readonly height: number;
};

/** Measures `section`'s grips (it is selected) and its hint, as {@link Marks}. */
async function marks(section: Locator): Promise<Marks> {
  const zoom = await page
    .locator(".editor__canvas iframe")
    .evaluate(
      (element: HTMLIFrameElement) => element.getBoundingClientRect().width / element.offsetWidth,
    );
  const seen = await section.evaluate((element, zoom) => {
    const document = element.ownerDocument;
    const view = document.defaultView;
    if (view === null) throw new Error("No canvas window");
    const onPage = (rect: Box): Box => ({
      left: rect.left + view.scrollX,
      right: rect.right + view.scrollX,
      top: rect.top + view.scrollY,
      bottom: rect.bottom + view.scrollY,
    });
    const px = (value: string) => Number.parseFloat(value) || 0;
    const outer = onPage(element.getBoundingClientRect());
    // Every text in it that shows something: what a grip must not cover.
    function* texts(root: Node): Generator<Text> {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (node instanceof Text && node.data.trim() !== "") yield node;
      }
    }
    const hint = element.querySelector<HTMLElement>("[data-wf-hint]");
    // Its drawn text's size; where it's drawn is measured below, as the + is placed (#1826).
    const hintSize =
      hint === null ? undefined : px(view.getComputedStyle(hint, "::after").fontSize);
    return {
      zoom,
      scroll: { x: view.scrollX, y: view.scrollY },
      ...(hintSize === undefined ? {} : { hintSize }),
      text: [...texts(element)].flatMap((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()].map(onPage);
      }),
      // The next element on the page, past Puck's wrapper round this one.
      below: [
        ...texts(element.parentElement?.nextElementSibling ?? document.createElement("i")),
      ].flatMap((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()].map(onPage);
      }),
      grips: [...document.querySelectorAll<HTMLElement>(".wf-grip")].map((grip) => ({
        name: `${grip.dataset["property"]} ${grip.dataset["side"]}`,
        box: onPage(grip.getBoundingClientRect()),
      })),
      ...[...document.querySelectorAll<HTMLElement>(".wf-add")]
        .filter((add) => add.checkVisibility())
        .slice(0, 1)
        .map((add) => ({ add: onPage(add.getBoundingClientRect()) }))[0],
      width: document.documentElement.scrollWidth,
      height: outer.bottom - outer.top,
    };
  }, zoom);
  const { scroll, hintSize, ...rest } = seen;
  if (hintSize === undefined) return rest;
  // Where the hint's text is drawn: the engine's own measure, which the + is placed by (#1826).
  const drawn = await section.locator("[data-wf-hint]").first().evaluate(drawnHintBox);
  const box = {
    left: drawn.left + scroll.x,
    right: drawn.right + scroll.x,
    top: drawn.top + scroll.y,
    bottom: drawn.bottom + scroll.y,
  };
  return { ...rest, hint: { size: hintSize, box } };
}

const meets = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** How far, on screen, `grip` reaches into `box` across the edge it is on; 0 when they don't meet. */
function reach(name: string, grip: Box, box: Box, zoom: number): number {
  const across =
    Math.min(grip.right, box.right) - Math.max(grip.left, box.left) > 0 &&
    Math.min(grip.bottom, box.bottom) - Math.max(grip.top, box.top) > 0;
  if (!across) return 0;
  const vertical = name.endsWith("top") || name.endsWith("bottom");
  const depth = vertical
    ? Math.min(grip.bottom, box.bottom) - Math.max(grip.top, box.top)
    : Math.min(grip.right, box.right) - Math.max(grip.left, box.left);
  return depth * zoom;
}

/**
 * What's wrong with `seen`, as "what: why", so a failure names every fault at once. A grip's
 * target may reach `allowance` px on screen into the section's text or its hint, and no more; it
 * meets no other grip's target, nor the floating + (#1821). The + covers none of the section's text
 * or hint, nor the next section's text (#1826).
 */
function faults(seen: Marks, allowance: number): string[] {
  const found: string[] = [];
  if (seen.hint !== undefined && seen.hint.size * seen.zoom < 10.95) {
    found.push(`hint: ${(seen.hint.size * seen.zoom).toFixed(1)} px on screen`);
  }
  for (const { name, box } of seen.grips) {
    const intoHint = seen.hint === undefined ? 0 : reach(name, box, seen.hint.box, seen.zoom);
    if (intoHint > allowance) found.push(`${name} grip: ${intoHint.toFixed(1)} px over the hint`);
    const intoText = Math.max(0, ...seen.text.map((text) => reach(name, box, text, seen.zoom)));
    if (intoText > allowance) {
      found.push(`${name} grip: ${intoText.toFixed(1)} px over the section's text`);
    }
    if (box.left < 0 || box.right > seen.width || box.top < 0) {
      found.push(`${name} grip: outside the page`);
    }
    if (seen.add !== undefined && meets(box, seen.add)) found.push(`${name} grip: over the +`);
  }
  // The + covers none of the section's text or hint, nor the next section's text, inside the page
  // (#1826, UI rules §8.2).
  if (seen.add !== undefined) {
    const add = seen.add;
    if (seen.text.some((text) => meets(add, text))) found.push("the +: over the section's text");
    if (seen.hint !== undefined && meets(add, seen.hint.box)) found.push("the +: over the hint");
    if (seen.below.some((text) => meets(add, text))) found.push("the +: over the next section");
    if (add.left < 0 || add.right > seen.width) found.push("the +: outside the page");
  }
  seen.grips.forEach(({ name, box }, at) => {
    for (const other of seen.grips.slice(at + 1)) {
      if (meets(box, other.box)) found.push(`${name} grip: over the ${other.name} grip`);
    }
  });
  return found;
}

const layers = () => left().getByRole("tree", { name: "Layers" });

/** Selects the layer `name` (the first of that name) in Layers, which selects it on the canvas. */
async function selectLayer(name: RegExp): Promise<void> {
  await layers().getByRole("treeitem", { name }).first().click();
}

for (const size of [
  { width: 960, height: 600 },
  { width: 1366, height: 768 },
]) {
  test(`hints readable and clear of the grips at Fit, 50% and 100%, ${size.width} × ${size.height} (#1789)`, async () => {
    app = await launchDesktopApp();
    page = await app.firstWindow();
    await waitForCanvas(page);
    await sizeWindow(app, page, size);
    await openBothColumns(page);

    // Contact buttons with none turned on: a section whose only content is its hint (#1785).
    await left().getByRole("tab", { name: "Add", exact: true }).click();
    await left().getByRole("button", { name: "Contact buttons", exact: true }).click();
    const panel = page.getByRole("region", { name: "Right panels" });
    await panel.getByRole("tab", { name: "Style" }).click();
    for (const name of ["Call button", "Email button"]) {
      await panel.getByRole("switch", { name }).click();
      await expect(panel.getByRole("switch", { name })).not.toBeChecked();
    }
    const hint = canvas().locator("[data-wf-hint]");
    await expect(hint).toBeVisible();
    const contact = canvas().locator("section", { has: hint });

    // The Header, which has no grips, left off this page: its first Section is at the page's top,
    // with no room above it for a grip (#1789).
    await dontPublish(page, "Header");
    await expect(canvas().locator(".site-header")).toHaveCount(0);
    const first = canvas().locator("section").first();
    await expect(first).toHaveText(/Welcome to our business/);

    const zoom = page
      .getByRole("toolbar", { name: "Canvas" })
      .getByRole("combobox", { name: "Zoom" });
    const heights: Record<string, number> = {};
    // Each section selected first, then each zoom: selecting the shared Footer's Contact buttons
    // shows the banner over the canvas, which fits the page again (#134, #1806).
    for (const [what, section, select] of [
      ["Contact buttons", contact, /^(On every page )?Contact buttons /],
      ["the page's first section", first, /^Section/],
    ] as const) {
      await selectLayer(select);
      await expect(canvas().locator(".wf-grip").first()).toBeVisible();
      for (const [label, scale] of [
        ["Fit", undefined],
        ["50%", "50%"],
        ["100%", "100%"],
      ] as const) {
        if (scale === undefined) {
          await zoom.selectOption("fit");
          await settledFit(page);
        } else {
          await zoom.selectOption(scale);
          await expect.poll(() => sizeReadout(page)).toMatch(new RegExp(`@ ${scale}$`));
        }
        // A grip on the page's edge reaches 0.7 px into text 16 px in from it at 33% (5.3 px on
        // screen, the grip 6): 1 px at Fit, none from 50%.
        const allowance = scale === undefined ? 1 : 0;
        // Once the grips have measured the zoom they are drawn at, and still at it after.
        await expect
          .poll(async () => faults(await marks(section), allowance), {
            message: `${what} at ${label}`,
          })
          .toEqual([]);
        await expect(zoom).toHaveValue(
          scale === undefined ? "fit" : String(Number.parseInt(scale, 10) / 100),
        );
        heights[label] = (await marks(contact)).height;
      }
    }
    // Zooming never lays the page out again (§8.2): the hint's slot stays its own size.
    expect(new Set(Object.values(heights)).size, JSON.stringify(heights)).toBe(1);

    // The Contact buttons' +, moved clear of its hint, can be pressed where it is at Fit, and still
    // says what it does (#1826).
    await selectLayer(/^(On every page )?Contact buttons /);
    await zoom.selectOption("fit");
    await settledFit(page);
    const add = canvas().locator(".wf-add").first();
    await expect(add).toHaveAccessibleName("Add a section here");
    await expect(add).toHaveAttribute("data-wf-tip", "Add a section here");
    await settled(add, "the +", { scroll: false });
  });
}

/**
 * A site whose Footer has three columns, the last a Heading showing Site Settings' phone number,
 * which is empty: its hint, in the narrowest place near the page's right edge. Returns the site
 * file's path, in `folder`.
 */
function siteWithPhoneInFooter(folder: string): string {
  const path = join(folder, "Bakery.wforge");
  const site = createSite({
    name: "Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
  });
  const column = (id: string, content: readonly unknown[]) => ({
    type: "FooterColumn",
    props: { id, content: [...content] },
  });
  const heading = (id: string, text: string, bindings?: Record<string, string>) => ({
    type: "Heading",
    props: { id, text, size: "small", ...(bindings === undefined ? {} : { bindings }) },
  });
  site.layout.footer = [
    {
      type: "Footer",
      props: {
        id: "footer",
        text: "Thanks for visiting.",
        variant: "columns",
        columns: [
          column("footer-one", [heading("footer-visit", "Visit us")]),
          column("footer-two", [heading("footer-open", "Open daily")]),
          column("footer-call", [heading("footer-phone", "Phone", { text: "contact.phone" })]),
        ],
      },
    },
  ] as typeof site.layout.footer;
  const store = ProjectStore.create(path, { name: "Bakery" });
  try {
    store.saveSite(site);
  } finally {
    store.close();
  }
  return path;
}

test("keeps a hint in the Footer's last column inside the page at Fit, 960 × 600 (#1789)", async () => {
  const folder = mkdtempSync(join(tmpdir(), "webforge-hint-"));
  try {
    app = await launchDesktopApp({ args: [siteWithPhoneInFooter(folder)] });
    page = await app.firstWindow();
    await waitForCanvas(page);
    await sizeWindow(app, page, { width: 960, height: 600 });
    await settledFit(page);

    const footer = canvas().locator(".site-footer");
    const hint = footer.locator("[data-wf-hint]");
    await expect(hint).toHaveText("Add your phone number in Site Settings");
    // Once it has been placed for the zoom it is drawn at.
    await expect
      .poll(async () => {
        const seen = await marks(footer);
        const drawn = seen.hint;
        if (drawn === undefined) return ["no hint"];
        const found: string[] = [];
        const onScreen = drawn.size * seen.zoom;
        if (onScreen < 10.95) found.push(`hint: ${onScreen.toFixed(1)} px on screen`);
        if (drawn.box.left < 0)
          found.push(`hint: ${(-drawn.box.left).toFixed(0)} px past the left`);
        if (drawn.box.right > seen.width + 0.5) {
          found.push(`hint: ${(drawn.box.right - seen.width).toFixed(0)} px past the right`);
        }
        return found;
      })
      .toEqual([]);
    // Nothing scrolls sideways: not the page, nor the canvas around it.
    const sideways = await canvas()
      .locator("html")
      .evaluate((root) => root.scrollWidth - root.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
    const around = await page
      .locator(".editor__canvas")
      .evaluate((area) => area.scrollWidth - area.clientWidth);
    expect(around).toBeLessThanOrEqual(0);
  } finally {
    // Closed before its folder goes, which it holds open.
    await app?.close();
    app = undefined;
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

// At 100% the page's left side is within reach since #1829 (PR 1833).
for (const scale of ["fit", "100%"] as const) {
  test(`a press on a section's text beside a grip reaches the text, at ${scale}, 960 × 600 (#1821)`, async () => {
    app = await launchDesktopApp();
    page = await app.firstWindow();
    await waitForCanvas(page);
    await sizeWindow(app, page, { width: 960, height: 600 });
    await openBothColumns(page);
    const zoom = page
      .getByRole("toolbar", { name: "Canvas" })
      .getByRole("combobox", { name: "Zoom" });
    if (scale === "fit") await settledFit(page);
    else {
      await settledFit(page);
      await zoom.selectOption(scale);
      await expect.poll(() => sizeReadout(page)).toMatch(new RegExp(`@ ${scale}$`));
    }
    await selectLayer(/^Section/);
    await expect(panel().getByRole("heading", { name: "Section", exact: true })).toBeVisible();
    const section = canvas().locator("section").first();
    await expect
      .poll(async () => faults(await marks(section), scale === "fit" ? 1 : 0))
      .toEqual([]);

    const seen = await marks(section);
    // The point of the section's text nearest any grip's target, outside every target by 1 px on
    // screen: at Fit a grip on the page's edge may reach the text's first pixel (UR-12).
    const step = 1 / seen.zoom;
    const inAny = (x: number, y: number) =>
      seen.grips.some(
        ({ box }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
      );
    let nearest: { x: number; y: number; gap: number } | undefined;
    for (const text of seen.text) {
      for (const { box } of seen.grips) {
        let x = Math.min(Math.max((box.left + box.right) / 2, text.left + step), text.right - step);
        const y = Math.min(
          Math.max((box.top + box.bottom) / 2, text.top + step),
          text.bottom - step,
        );
        // Past the target, along the line, while still on the text.
        if (inAny(x, y)) x = box.right + step;
        if (x > text.right - step || inAny(x, y)) continue;
        const gap = Math.hypot(
          Math.max(box.left - x, 0, x - box.right),
          Math.max(box.top - y, 0, y - box.bottom),
        );
        if (nearest === undefined || gap < nearest.gap) nearest = { x, y, gap };
      }
    }
    if (nearest === undefined) throw new Error("No text beside a grip in the section");
    // In view: above Fit the canvas scrolls sideways, and its frame may start off the window, its
    // left side reached by scrolling since #1829. The canvas's scroller brings the point into view.
    // The canvas's scroller, as canvas-toolbar.spec.ts's `pageEdges` finds it: a test-side scroll,
    // which the app's own bringing into view (#1834) doesn't depend on.
    const canvasFrame = page.locator(".editor__canvas iframe");
    await page.evaluate(
      ({ selector, x, zoom }) => {
        const scroller = document.querySelector<HTMLElement>(selector)?.parentElement;
        const frame = document.querySelector<HTMLIFrameElement>(".editor__canvas iframe");
        if (scroller === null || scroller === undefined || frame === null) return;
        const onWindow = frame.getBoundingClientRect().left + x * zoom;
        const shown = scroller.getBoundingClientRect();
        if (onWindow < shown.left + 40 || onWindow > shown.right - 40) {
          scroller.scrollLeft += onWindow - (shown.left + shown.width / 2);
        }
      },
      { selector: CANVAS_INNER, x: nearest.x, zoom: seen.zoom },
    );
    // From the page's own pixels to the window's: the frame's place and the zoom.
    const frame = await canvasFrame.boundingBox();
    const scroll = await canvas()
      .locator("html")
      .evaluate((root) => ({ x: root.scrollLeft, y: root.scrollTop }));
    if (frame === null) throw new Error("No canvas");
    // What the press lands on, named in a failure.
    const point = { x: nearest.x - scroll.x, y: nearest.y - scroll.y };
    const under = await canvas()
      .locator("body")
      .evaluate((body, at) => {
        const hit = body.ownerDocument.elementFromPoint(at.x, at.y);
        return hit === null ? "nothing" : `${hit.tagName.toLowerCase()}.${hit.className}`;
      }, point);
    // Whether the press lands on a grip: noted as it goes down, before anything handles it.
    await canvas()
      .locator("body")
      .evaluate((body) => {
        const view = body.ownerDocument.defaultView as (Window & { gripPressed?: boolean }) | null;
        if (view === null) return;
        view.gripPressed = false;
        body.ownerDocument.addEventListener(
          "pointerdown",
          (event) => {
            if (
              event.target instanceof Element &&
              event.target.closest(".wf-grip, .wf-width-grip")
            ) {
              view.gripPressed = true;
            }
          },
          { capture: true, once: true },
        );
      });
    const onWindow = { x: frame.x + point.x * seen.zoom, y: frame.y + point.y * seen.zoom };
    // What's there in the window: the canvas, not a panel beside it.
    const inWindow = await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      return hit === null
        ? "nothing"
        : hit.tagName === "IFRAME"
          ? "iframe"
          : `${hit.tagName.toLowerCase()}.${String(hit.className).slice(0, 40)}`;
    }, onWindow);
    expect(inWindow, `the press at ${JSON.stringify(onWindow)} in the window`).toBe("iframe");
    await page.mouse.click(onWindow.x, onWindow.y);
    const onGrip = await canvas()
      .locator("body")
      .evaluate(
        (body) =>
          (body.ownerDocument.defaultView as (Window & { gripPressed?: boolean }) | null)
            ?.gripPressed === true,
      );
    expect(onGrip, `pressed at ${JSON.stringify(point)} on ${under}: a grip took it`).toBe(false);
    // The text takes the press: it is ready to type in (a click on text edits it in place), or its
    // element is selected; no grip took it.
    await expect
      .poll(
        async () =>
          (await canvas()
            .locator("body")
            .evaluate(
              (body) =>
                body.ownerDocument.activeElement?.closest(".site-section [contenteditable]") !==
                null,
            )) ||
          (await panel()
            .getByRole("heading", { name: /^(Heading|Text)$/ })
            .isVisible()),
        { message: `pressed at ${JSON.stringify(point)} on ${under}` },
      )
      .toBe(true);
    await expect(canvas().locator(".wf-grip-readout")).toHaveCount(0);
  });
}

// Every grip of the selected section can be pressed where it is, the bar below the page's first
// section (no room above it) and above a section further down, its margins at L, in each window
// size the bar has covered a grip in (#1957): a grip the bar would cover moves along its edge.
for (const size of [
  { width: 960, height: 600 },
  { width: 1280, height: 720 },
  // CI's Linux window.
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
]) {
  test(`a press on each grip reaches it, clear of the section's bar and the canvas's edges, ${size.width} × ${size.height} (#1957, #2015)`, async () => {
    app = await launchDesktopApp();
    page = await app.firstWindow();
    await waitForCanvas(page);
    await sizeWindow(app, page, size);
    await openBothColumns(page);

    // A second section, after the page's first: its bar goes above it, the first's below.
    await selectLayer(/^Section/);
    await left().getByRole("tab", { name: "Add", exact: true }).click();
    await left().getByRole("button", { name: "Section", exact: true }).click();
    const sections = canvas().locator("section.site-section");
    await expect(sections).toHaveCount(2);

    for (const [where, index] of [
      ["the page's first section, its bar below it", 0],
      ["a section further down, its bar above it", 1],
    ] as const) {
      await layers()
        .getByRole("treeitem", { name: /^Section/ })
        .nth(index)
        .click();
      await expect(panel().getByRole("heading", { name: "Section", exact: true })).toBeVisible();
      await panel().getByRole("tab", { name: "Style" }).click();
      const outside = panel()
        .getByRole("radiogroup", { name: /^Space outside/ })
        .first();
      await outside.getByRole("radio", { name: "L", exact: true }).click();
      await expect(sections.nth(index)).toHaveCSS("margin-top", "64px");
      // Every grip: the top and bottom ones, which a bar above or below can cover (#1957), and a
      // full-width section's left and right padding grips on the page's edges, beside the canvas's
      // resize handles (#2015).
      for (const [property, sides] of [
        ["padding", ["top", "right", "bottom", "left"]],
        ["margin", ["top", "bottom"]],
      ] as const) {
        for (const side of sides) {
          const grip = canvas().locator(
            `.wf-grip[data-property="${property}"][data-side="${side}"]`,
          );
          // Fails naming what a press at its centre would hit, should something cover it.
          const box = await settled(grip, `${where}: its ${property} ${side} grip`);
          if (property !== "margin") continue;
          // The margin grips, the issue's: a press opens the grip's own picker.
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          const name = `Space outside ${side === "top" ? "Top" : "Bottom"}`;
          await expect(page.getByRole("menu", { name }), where).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(page.getByRole("menu")).toHaveCount(0);
        }
      }
    }
    // The grips never moved so often they were held: no loop between them and the bar (CI's hang).
    const held = await canvas()
      .locator("body")
      .evaluate(
        (body, name) =>
          body.ownerDocument.defaultView?.performance.getEntriesByName(name).length ?? 0,
        GRIPS_HELD,
      );
    expect(held).toBe(0);
  });
}
