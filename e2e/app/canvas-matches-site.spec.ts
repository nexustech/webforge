import type { Browser, FrameLocator, Locator, Page } from "@playwright/test";
import {
  CANVAS_HINT_ATTRIBUTE,
  EMPTY_DROP_ZONE,
  INLINE_TEXT,
  UNPUBLISHED_WRAPPER_ATTRIBUTE,
} from "@webforge/engine/puck-dom";
import { CUSTOM_CODE_CLASS } from "@webforge/model";
import { siteComponents } from "../export/sites/site.js";
import { colourDistance } from "../screen-colour.js";
import { timeForRun } from "./budget.js";
import { showDevice } from "./canvas-click.js";
import {
  asAdded,
  type Drawing,
  drawnSite,
  END,
  filledIn,
  MARK,
  pageOf,
} from "./canvas-drawings.js";
import {
  type Drawn,
  differencesOf,
  drawnBy,
  numbersIn,
  pictureIn,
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
 * those that differ by a fault, each with its open issue.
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
} satisfies Record<string, Reasons>;

const CROPPED = "a picture cropped in Media and cut again to another shape (#3230)";

/**
 * The drawings whose picture shows another part on the canvas than on the site: faults, each with
 * its open issue.
 */
const KNOWN_PICTURE_FAULTS: Reasons = {
  "Image, portrait": CROPPED,
  "Gallery, grid of portraits": CROPPED,
  "Hero, its picture filling its half": CROPPED,
  "LatestPosts, cards": CROPPED,
  "Pricing, cards": CROPPED,
};

/**
 * The drawings whose picture is compared: one for each way to cut it, at a size that fits the
 * canvas's own window, as a part outside it isn't in its screenshot.
 */
const CUT_PICTURES = [
  "Image, square",
  "Gallery, grid",
  "Team, cards",
  ...Object.keys(KNOWN_PICTURE_FAULTS),
];

let components: Awaited<ReturnType<typeof siteComponents>>;
let drawings: readonly Drawing[];

test.beforeAll(async () => {
  components = await siteComponents();
});

/** The same letters on both sides, and no scroll bar, which only one of the browsers gives room. */
const ALIKE = `
  * { text-rendering: geometricPrecision !important; scrollbar-width: none !important; }
`;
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
    await site.evaluate(() => {
      for (const image of document.images) image.loading = "eager";
    });
    await check({ canvas, site });
  } finally {
    await preview.close();
  }
}

/** Checks that every drawing is the same on both sides, but for those `lists` names. */
async function expectTheSame(
  page: Page,
  { canvas, site }: Sides,
  lists: { readonly meant: Reasons; readonly nothing: Reasons; readonly faults: Reasons },
): Promise<void> {
  await styled(canvas.locator("head"), NO_TINT + hiding(ONLY_ON_THE_CANVAS));
  await styled(site.locator("head"), hiding(ONLY_ON_THE_SITE));
  const nameOf = (key: string) =>
    drawings[Number(key)]?.name ?? (key === "header" ? "Header" : "Footer");
  const excused = { ...lists.meant, ...lists.faults };
  const differed = new Set<string>();
  let empty: string[] = [];
  for (const device of ["Desktop", "Mobile"] as const) {
    await showDevice(page, device);
    let seen = new Map<string, readonly string[]>();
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
          const [here, there]: Drawn[] = [
            await drawnBy(canvas.locator("body")),
            await drawnBy(site.locator("body")),
          ];
          if (here === undefined || there === undefined) return ["not read"];
          const keys = Object.keys(here);
          seen = new Map(
            keys.map((key) => [nameOf(key), differencesOf(here[key] ?? [], there[key] ?? [])]),
          );
          empty = keys
            .filter((key) => [here, there].every((side) => (side[key] ?? []).length === 0))
            .map(nameOf);
          return [...seen].flatMap(([name, found]) =>
            found.length === 0 || name in excused
              ? []
              : [`${name}: ${found.slice(0, 4).join(" | ")}`],
          );
        },
        { message: `at ${device}`, timeout: timeForRun(30_000), intervals: [500] },
      )
      .toEqual([]);
    for (const [name, found] of seen) if (found.length > 0) differed.add(name);
  }
  // A list with something in it that no longer needs to be there would hide the next fault.
  expect(Object.keys(excused).filter((name) => !differed.has(name))).toEqual([]);
  expect(empty).toEqual(Object.keys(lists.nothing));
}

/** The first picture that shows in drawing `index`. */
const pictureOf = (side: Locator, index: number) => {
  const mark = `*[self::h1 or self::h2][starts-with(normalize-space(), "${MARK}")]`;
  return side
    .locator(`xpath=.//img[normalize-space(preceding::${mark}[1]) = "${MARK}${index}"]`)
    .filter({ visible: true })
    .first();
};

/** Each drawing's picture shows the same part of it on both sides, but for the known faults. */
async function expectTheSamePictures(page: Page, { canvas, site }: Sides): Promise<void> {
  await expect(page.getByText("Opened in your browser")).toBeHidden();
  await showDevice(page, "Desktop");
  const reader = await site.context().newPage();
  /** How many points of the picture differ: a few do on an edge in it, drawn at two sizes. */
  const pointsApart = async (name: string) => {
    const index = drawings.findIndex((drawing) => drawing.name === name);
    expect(index, `${name} is drawn`).toBeGreaterThan(-1);
    const ours = await pictureIn(pictureOf(canvas.locator("body"), index), reader);
    const its = await pictureIn(pictureOf(site.locator("body"), index), reader);
    return ours.filter((colour, at) => colourDistance(colour, its[at] ?? [0, 0, 0]) > 24).length;
  };
  // Until the canvas has its new size, which a picture of it can come before.
  let apart = CUT_PICTURES.filter((name) => !(name in KNOWN_PICTURE_FAULTS));
  await expect
    .poll(
      async () => {
        const found: Record<string, number> = {};
        for (const name of apart) {
          const points = await pointsApart(name);
          if (points > 4) found[name] = points;
        }
        apart = Object.keys(found);
        return found;
      },
      { message: "pictures, by how many points differ", timeout: timeForRun(30_000) },
    )
    .toEqual({});
  for (const name of Object.keys(KNOWN_PICTURE_FAULTS)) {
    expect(await pointsApart(name), `${name}: put right?`).toBeGreaterThan(4);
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
      await expectTheSame(page, sides, FILLED);

      await expectTheSamePictures(page, sides);
    });
  });
});

test("sees a part that's 2 px out, and lets half a pixel and an empty line be", async ({
  browser,
}) => {
  const context = await browser.newContext();
  try {
    const [canvas, site] = [await context.newPage(), await context.newPage()];
    const draw = async (page: Page, moved: number, line: string) => {
      const box = `<div style="margin-top:${moved}px;border:1px solid">Words</div>`;
      await page.setContent(
        `<body style="margin:0"><h2 style="margin:0">${MARK}0</h2>${line}${box}</body>`,
      );
      await styled(page.locator("head"), hiding(ONLY_ON_THE_CANVAS));
      return (await drawnBy(page.locator("body")))[0] ?? [];
    };
    const line = (words: string) =>
      `<p style="margin:0;height:20px"><span class="_InlineTextField_1">${words}</span></p>`;
    const there = await draw(site, 0, "");

    expect(differencesOf(await draw(canvas, 0.5, ""), there)).toEqual([]);
    expect(differencesOf(await draw(canvas, 2, ""), there)).toHaveLength(2);
    // An empty text's line is let off, and never a text with words in it.
    expect(differencesOf(await draw(canvas, 0, line("")), there)).toEqual([]);
    expect(differencesOf(await draw(canvas, 0, line("More")), there)).toHaveLength(1);
  } finally {
    await context.close();
  }
});
