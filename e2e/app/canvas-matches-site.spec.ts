import type { Browser, FrameLocator, Page } from "@playwright/test";
import {
  CANVAS_HINT_ATTRIBUTE,
  EMPTY_DROP_ZONE,
  INLINE_TEXT,
  UNPUBLISHED_WRAPPER_ATTRIBUTE,
} from "@webforge/engine/puck-dom";
import { CUSTOM_CODE_CLASS } from "@webforge/model";
import { siteComponents } from "../export/sites/site.js";
import { timeForRun } from "./budget.js";
import { showDevice } from "./canvas-click.js";
import {
  asAdded,
  CROP,
  type Drawing,
  drawnSite,
  END,
  filledIn,
  MARK,
  pageOf,
} from "./canvas-drawings.js";
import {
  ALIKE,
  differencesOf,
  drawnBy,
  ITS_END,
  numbersIn,
  picturesApart,
  styled,
  tooSmallToDropInto,
} from "./canvas-parts.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import type { WebforgeApp } from "./launch.js";
import { openPreview, previewAddress } from "./sites.js";
import { expect, test } from "./test.js";

// The canvas lays every section and element out as the site does (#3028). Each kind is drawn on the
// canvas and in Preview, at Desktop and Mobile, and the two are compared, text by text and box by
// box: where each is, how big it is and how it looks. The kinds come from the component library, so
// a new one joins by itself. docs/components.md says what to do when one differs.

/** Each thing meant to differ, with why. */
type Reasons = Readonly<Record<string, string>>;

/** What only the canvas draws, by its selector: hidden there, so the rest closes up as on the site. */
const ONLY_ON_THE_CANVAS: Reasons = {
  [`[${UNPUBLISHED_WRAPPER_ATTRIBUTE}]`]: "an item that isn't published, there to publish again",
  [`:has(> [${CANVAS_HINT_ATTRIBUTE}])`]: "what to fill in, and where",
  ".btn-disabled": "a button without a link, which the site leaves out",
  ".site-buy-button > :has(> .btn-disabled)": "its row in a Buy button, which keeps its gap",
  [EMPTY_DROP_ZONE]: "a place to drop something into",
  [`:has(> ${INLINE_TEXT}:empty)`]: "an empty text's line, to click and type in",
  [`.${CUSTOM_CODE_CLASS} > :is(span, p)`]: "the label on the person's own code, and its hint",
};

/** What only a script draws on the site, by its selector: hidden there. */
const ONLY_ON_THE_SITE: Reasons = {
  "[data-wf-embed-controls]": "the button that loads a video or a map, which the canvas never does",
  "[data-wf-carousel-controls]": "the arrows of a row of pictures wider than the page",
  "[data-wf-announcement-close]": "the button that closes the Announcement bar",
};

const TABS = "every tab is open on the canvas, to edit; the site shows one at a time";
const SLIDES = "the slides are one under another on the canvas, to edit";

const BLOG = "a post's own, in a Blog's design: nothing on any other page";

/**
 * The drawings meant to differ as they're first added, those that draw nothing on either, and
 * those that differ by a fault, each with its open issue. In `pictures`, those whose picture shows
 * another part of it, a fault too: each picture is compared, in every drawing but these.
 */
const ADDED = {
  meant: {
    Image: "the place for its picture",
    ContactDetails: "its parts' titles, over hints for the details Site Settings hasn't got",
    "Features, its first item not published":
      "its rows are centred by counting the cards, and the unpublished one is there to count",
    Tabs: TABS,
    "Tabs, its first item not published": TABS,
    Logos: "the places for its logos",
    "Logos, its first item not published": "the places for its logos",
  },
  nothing: {
    Section: "empty",
    Button: "no link yet",
    Spacer: "only its space",
    SocialLinks: "no profiles in Site Settings yet",
    Carousel: "no slides yet",
    EmbedVideo: "no address yet",
    EmbedMap: "no address yet",
    CustomCode: "no code yet",
    PostTags: BLOG,
    ContactButtons: "no details in Site Settings yet",
    ShareButtons: BLOG,
  },
  faults: {},
  pictures: {},
} satisfies Record<string, Reasons>;

/** The same lists, once the drawings are filled in. */
const FILLED = {
  meant: {
    "Carousel, images": SLIDES,
    "Carousel, testimonials": SLIDES,
    "Carousel, logos": SLIDES,
    "Testimonials, single": SLIDES,
    Tabs: TABS,
    ContactButtons: "in their place in the page on the canvas; in the window's corner on the site",
  },
  nothing: { Spacer: "only its space", PostTags: BLOG, ShareButtons: BLOG },
  faults: {},
  pictures: {},
} satisfies Record<string, Reasons>;

let components: Awaited<ReturnType<typeof siteComponents>>;
let drawings: readonly Drawing[];

test.beforeAll(async () => {
  components = await siteComponents();
});

/** No tint on the place the pointer was last over, which stays once it has left the canvas. */
const NO_TINT = `[class*="_DropZone--hoveringOverArea_"] { --puck-slot-color-bg: transparent; }`;
const hiding = (parts: Reasons) =>
  `${ALIKE} ${Object.keys(parts).join(", ")} { display: none !important; }`;

/** The canvas's page and the site's, open side by side. */
type Sides = { readonly canvas: FrameLocator; readonly site: Page };

/** Opens the site in Preview beside the canvas, for `check`. */
async function besidePreview(
  { app, page, browser }: { app: WebforgeApp; page: Page; browser: Browser },
  code: "Keep the code" | undefined,
  check: (sides: Sides) => Promise<void>,
): Promise<void> {
  await sizeWindow(app, page, { width: 1366, height: 768 });
  const { canvas } = editor(page);
  await expect(canvas.getByText(END)).toBeAttached({ timeout: timeForRun(60_000) });
  const address = await previewAddress(app, page, code);
  const preview = await browser.newContext({ reducedMotion: "reduce" });
  try {
    const site = await preview.newPage();
    await openPreview(site, address);
    await check({ canvas, site });
  } finally {
    await preview.close();
  }
}

/** Loads the pictures further down too. Runs in the page. */
const loadPictures = (body: Element) => {
  for (const image of body.ownerDocument.images) image.loading = "eager";
};

/** Checks that every drawing is the same on both sides, but for those `lists` names. */
async function expectTheSame(
  page: Page,
  { canvas, site }: Sides,
  lists: {
    readonly meant: Reasons;
    readonly nothing: Reasons;
    readonly faults: Reasons;
    readonly pictures: Reasons;
  },
  crop?: typeof CROP,
): Promise<void> {
  await styled(canvas.locator("head"), NO_TINT + hiding(ONLY_ON_THE_CANVAS));
  await styled(site.locator("head"), hiding(ONLY_ON_THE_SITE));
  const nameOf = (key: string) =>
    drawings[Number(key)]?.name ?? (key === "header" ? "Header" : "Footer");
  const excused = { ...lists.meant, ...lists.faults };
  const differed = new Set<string>();
  const picturesDiffered = new Set<string>();
  for (const body of [canvas.locator("body"), site.locator("body")])
    await body.evaluate(loadPictures);
  let empty: string[] = [];
  for (const device of ["Desktop", "Mobile"] as const) {
    await showDevice(page, device);
    let seen = new Map<string, readonly string[]>();
    let pictures = new Map<string, readonly string[]>();
    // Softly, so a run says what differs at both widths.
    await expect
      .configure({ soft: true })
      .poll(
        async () => {
          const size = await canvas.locator("html").evaluate((html) => ({
            width: html.clientWidth,
            height: html.ownerDocument.defaultView?.innerHeight ?? 0,
          }));
          if (device === "Mobile" && size.width > 600) return [`${size.width} px wide still`];
          await site.setViewportSize(size);
          const here = await drawnBy(canvas.locator("body"), crop);
          const there = await drawnBy(site.locator("body"), crop);
          const keys = Object.keys(here);
          seen = new Map(
            keys.map((key) => [nameOf(key), differencesOf(here[key] ?? [], there[key] ?? [])]),
          );
          pictures = new Map(
            keys.map((key) => [nameOf(key), picturesApart(here[key] ?? [], there[key] ?? [])]),
          );
          // Nothing but where it ends.
          empty = keys
            .filter((key) =>
              [here, there].every((side) => side[key]?.every(({ what }) => what === ITS_END)),
            )
            .map(nameOf);
          const unexpected = (all: typeof seen, known: Reasons) =>
            [...all].flatMap(([name, found]) =>
              found.length === 0 || name in known
                ? []
                : [`${name}: ${found.slice(0, 4).join(" | ")}`],
            );
          return [...unexpected(seen, excused), ...unexpected(pictures, lists.pictures)];
        },
        { message: `at ${device}`, timeout: timeForRun(30_000), intervals: [500] },
      )
      .toEqual([]);
    for (const [name, found] of seen) if (found.length > 0) differed.add(name);
    for (const [name, found] of pictures) if (found.length > 0) picturesDiffered.add(name);
  }
  // A list with something in it that no longer needs to be there would hide the next fault.
  expect(Object.keys(excused).filter((name) => !differed.has(name))).toEqual([]);
  expect(Object.keys(lists.pictures).filter((name) => !picturesDiffered.has(name))).toEqual([]);
  expect(empty).toEqual(Object.keys(lists.nothing));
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
    await besidePreview({ app, page, browser }, undefined, async (sides) => {
      const body = sides.canvas.locator("body");
      // Each thing hidden is there to hide, or its name has changed and it hides nothing.
      for (const part of Object.keys(ONLY_ON_THE_CANVAS)) {
        await expect(sides.canvas.locator(part), part).not.toHaveCount(0);
      }
      // A place to drop into has no match on the site to compare it with (#3052).
      expect(await tooSmallToDropInto(body)).toEqual([]);

      // The numbers a visitor sees (#3048), before the items that aren't published are hidden:
      // a list doesn't count an item with no box.
      const unseen = await styled(
        sides.canvas.locator("head"),
        `[${UNPUBLISHED_WRAPPER_ATTRIBUTE}] { visibility: hidden !important; }`,
      );
      expect(await numbersIn(page, "its canvas")).toEqual(await numbersIn(sides.site));
      await unseen.evaluate((style) => style.remove());

      await expectTheSame(page, sides, ADDED);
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
    await besidePreview({ app, page, browser }, "Keep the code", async (sides) => {
      // Nothing left to fill in, or what's missing would be left out of the comparison.
      for (const part of [EMPTY_DROP_ZONE, ".btn-disabled", `[${CANVAS_HINT_ATTRIBUTE}]`]) {
        await expect(sides.canvas.locator(part), part).toHaveCount(0);
      }
      for (const part of Object.keys(ONLY_ON_THE_SITE)) {
        await expect(sides.site.locator(part), part).not.toHaveCount(0);
      }
      expect(await numbersIn(page, "its canvas")).toEqual(await numbersIn(sides.site));
      await expectTheSame(page, sides, FILLED, CROP);
    });
  });
});

test("sees a picture that shows another part, or is stretched", async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>';
    const draw = async (style: string) => {
      const picture = `<img src='data:image/svg+xml,${svg}' style="width:100px;height:100px;${style}">`;
      await page.setContent(`<body><h2>${MARK}0</h2>${picture}<h2>${END}</h2></body>`);
      return (await drawnBy(page.locator("body")))[0] ?? [];
    };
    const there = await draw("object-fit:cover;object-position:60% 30%");

    expect(picturesApart(await draw("object-fit:cover;object-position:60% 80%"), there)).toEqual(
      [],
    );
    for (const style of [
      "object-fit:cover",
      "object-fit:contain",
      "object-view-box:inset(0 50% 0 0)",
    ])
      expect(picturesApart(await draw(style), there), style).toHaveLength(1);
    // Both show all of it, one of them squashed.
    const whole = await draw("object-fit:contain");
    expect(picturesApart(await draw("object-fit:contain"), whole)).toEqual([]);
    expect(picturesApart(await draw(""), whole)).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test("sees a part that's 2 px out, and lets half a pixel and an empty line be", async ({
  browser,
}) => {
  const context = await browser.newContext();
  try {
    const [canvas, site] = [await context.newPage(), await context.newPage()];
    const draw = async (page: Page, moved: number, line: string, below = 0) => {
      const box = `<div style="margin-top:${moved}px;border:1px solid">Words</div>`;
      await page.setContent(
        `<body style="margin:0"><h2 style="margin:0">${MARK}0</h2>${line}${box}<h2 style="margin:${below}px 0 0">${END}</h2></body>`,
      );
      await styled(page.locator("head"), hiding(ONLY_ON_THE_CANVAS));
      return (await drawnBy(page.locator("body")))[0] ?? [];
    };
    const line = (words: string) =>
      `<p style="margin:0;height:20px"><span class="_InlineTextField_1">${words}</span></p>`;
    const there = await draw(site, 0, "");

    expect(differencesOf(await draw(canvas, 0.5, ""), there)).toEqual([]);
    expect(differencesOf(await draw(canvas, 2, ""), there)).toHaveLength(3);
    // The space under the last thing counts as well.
    expect(differencesOf(await draw(canvas, 0, "", 0.5), there)).toEqual([]);
    expect(differencesOf(await draw(canvas, 0, "", 2), there)).toHaveLength(1);
    // An empty text's line is let off, and never a text with words in it.
    expect(differencesOf(await draw(canvas, 0, line("")), there)).toEqual([]);
    expect(differencesOf(await draw(canvas, 0, line("More")), there)).toHaveLength(1);
    // A text as tall on both, whose lines break in other places (#1923).
    // At several widths, as where a line breaks depends on the system's letters.
    const title = (wraps: string, width: number) =>
      `<p style="margin:0;width:${width}px;font:32px/40px sans-serif;text-wrap-style:${wraps}">Clear advice for growing businesses</p>`;
    const found: string[] = [];
    for (let width = 300; width <= 500; width += 20) {
      const even = await draw(site, 0, title("balance", width));
      expect(differencesOf(await draw(canvas, 0, title("balance", width)), even)).toEqual([]);
      found.push(...differencesOf(await draw(canvas, 0, title("auto", width)), even));
    }
    expect(found).not.toEqual([]);
    for (const each of found) expect(each).toContain("lines from words");
  } finally {
    await context.close();
  }
});
