import type { Browser, FrameLocator, Page } from "@playwright/test";
import {
  CANVAS_HINT_ATTRIBUTE,
  EMPTY_DROP_ZONE,
  INLINE_TEXT,
  UNPUBLISHED_WRAPPER_ATTRIBUTE,
} from "@webforge/engine/puck-dom";
import { siteComponents } from "../export/sites/site.js";
import { timeForRun } from "./budget.js";
import { showDevice } from "./canvas-click.js";
import { asAdded, type Drawing, drawnSite, END, filledIn, pageOf } from "./canvas-drawings.js";
import {
  type Drawn,
  differencesOf,
  drawnBy,
  numbersIn,
  tooSmallToDropInto,
} from "./canvas-parts.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import type { WebforgeApp } from "./launch.js";
import { openPreview, previewAddress } from "./sites.js";
import { expect, test } from "./test.js";

// The canvas lays every section and element out as the site does (#3028): each kind is drawn on the
// canvas and opened in Preview, and the two are compared, text by text and box by box.

/** What only the canvas draws, hidden there before the two are compared, and why it's drawn. */
const ONLY_ON_THE_CANVAS: Readonly<Record<string, string>> = {
  [`[${UNPUBLISHED_WRAPPER_ATTRIBUTE}]`]: "an item that isn't published, shown to publish again",
  [`:has(> [${CANVAS_HINT_ATTRIBUTE}])`]: "what to fill in, and where",
  ".btn-disabled": "a button without a link, which the site leaves out",
  [EMPTY_DROP_ZONE]: "a place to drop something into",
  [`:has(> ${INLINE_TEXT}:empty)`]: "an empty text's line, to click and type in",
};

/** What only a script draws on the site, hidden there. */
const ONLY_ON_THE_SITE: Readonly<Record<string, string>> = {
  "[data-wf-embed-controls]": "the button that loads a video or a map, which the canvas never does",
  "[data-wf-announcement-close]": "the button that closes the Announcement bar",
};

const hiding = (parts: Readonly<Record<string, string>>) =>
  `${Object.keys(parts).join(", ")} { display: none !important; }
   * { text-rendering: geometricPrecision !important; }
   html { scrollbar-width: none !important; }`;

let components: Awaited<ReturnType<typeof siteComponents>>;
let drawings: readonly Drawing[];

test.beforeAll(async () => {
  components = await siteComponents();
});

async function compare(
  { app, page, browser }: { app: WebforgeApp; page: Page; browser: Browser },
  before: (canvas: FrameLocator, site: Page) => Promise<void>,
) {
  await sizeWindow(app, page, { width: 1366, height: 768 });
  const { canvas } = editor(page);
  await expect(canvas.getByText(END)).toBeAttached({ timeout: timeForRun(60_000) });
  const address = await previewAddress(app, page);
  const preview = await browser.newContext({ reducedMotion: "reduce" });
  try {
    const site = await preview.newPage();
    await openPreview(site, address);
    await before(canvas, site);
    await canvas.locator("head").evaluate((head, css) => {
      const style = head.ownerDocument.createElement("style");
      style.textContent = css;
      head.append(style);
    }, hiding(ONLY_ON_THE_CANVAS));
    await site.addStyleTag({ content: hiding(ONLY_ON_THE_SITE) });
    await site.evaluate(() => {
      for (const image of document.images) image.loading = "eager";
    });
    const nameOf = (key: string) =>
      drawings[Number(key)]?.name ?? (key === "end" ? "Footer" : "Header");
    for (const device of ["Desktop", "Mobile"] as const) {
      await showDevice(page, device);
      let read: { canvas: Drawn; site: Drawn } | undefined;
      await expect
        .poll(
          async () => {
            const size = await canvas.locator("html").evaluate((html) => ({
              width: html.clientWidth,
              height: html.ownerDocument.defaultView?.innerHeight ?? 0,
            }));
            if (device === "Mobile" && size.width > 600) return [`${size.width} px wide still`];
            await site.setViewportSize(size);
            read = {
              canvas: await drawnBy(canvas.locator("body")),
              site: await drawnBy(site.locator("body")),
            };
            const { canvas: here, site: there } = read;
            return Object.keys(here).flatMap((key) => {
              const found = differencesOf(here[key] ?? [], there[key] ?? []);
              return found.length === 0
                ? []
                : [`${nameOf(key)} at ${device}: ${found.slice(0, 4).join(" | ")}`];
            });
          },
          { timeout: timeForRun(20_000), intervals: [500] },
        )
        .toEqual([]);
    }
  } finally {
    await preview.close();
  }
}

test.describe("everything as it's first added", () => {
  test.use({
    siteFile: drawnSite(
      () => components,
      () => {
        drawings = asAdded(components);
        return pageOf(components, drawings);
      },
      "empty",
    ),
  });

  test("is on the canvas as on the site", async ({ app, page, browser }) => {
    test.setTimeout(timeForRun(180_000));
    await compare({ app, page, browser }, async (canvas, site) => {
      expect.soft(await tooSmallToDropInto(canvas.locator("body"), EMPTY_DROP_ZONE)).toEqual([]);
      const style = await canvas.locator("head").evaluateHandle((head, css) => {
        const made = head.ownerDocument.createElement("style");
        made.textContent = css;
        head.append(made);
        return made;
      }, `[${UNPUBLISHED_WRAPPER_ATTRIBUTE}] { visibility: hidden !important; }`);
      expect.soft(await numbersIn(page, "its canvas")).toEqual(await numbersIn(site));
      await style.evaluate((made) => made.remove());
    });
  });
});

test.describe("everything filled in, in each layout", () => {
  test.use({
    siteFile: drawnSite(
      () => components,
      () => {
        drawings = filledIn(components);
        return pageOf(components, drawings);
      },
      "filled",
    ),
  });

  test("is on the canvas as on the site", async ({ app, page, browser }) => {
    test.setTimeout(timeForRun(180_000));
    await compare({ app, page, browser }, async (canvas) => {
      await expect.soft(canvas.locator(EMPTY_DROP_ZONE)).toHaveCount(0);
      await expect.soft(canvas.locator(".btn-disabled")).toHaveCount(0);
      await expect.soft(canvas.locator(`[${CANVAS_HINT_ATTRIBUTE}]`)).toHaveCount(0);
    });
  });
});
