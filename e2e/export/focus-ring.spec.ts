import { basename } from "node:path";
import type { Page } from "@playwright/test";
import { AA_LARGE, srgbContrast } from "@webforge/themes";
import { colourReader } from "../drawn-colour.js";
import { screenColours } from "../screen-colour.js";
import { type Kind, readRings } from "./ring-reader.js";
import { GROUND_SITES, MARKS_SITES, MARKS_THEMED_SITES } from "./sites/box-text.js";
import { CAROUSEL_SITE } from "./sites/carousel.js";
import { JOINED_SITE } from "./sites/joined.js";
import { OWN_COMPONENT_SITE } from "./sites/own-component.js";
import { PICTURES, RINGS_SITE, TOUCHING } from "./sites/rings.js";
import type { FixtureSite } from "./sites/site.js";
import { expect, openSite, test } from "./test.js";

// What a visitor's keyboard is on, and where they type, seen on every Background (#3087, #3093): as
// each browser draws them. The sums for every colour there is are packages/themes' seen-parts.test.ts.

/** The sites Chromium alone reads: a theme each, whose rings are the same rule. */
const THEMED: readonly object[] = [GROUND_SITES[1], ...MARKS_THEMED_SITES];

type Least = Readonly<Partial<Record<Kind, number>>>;
const GROUND_INDEX: Least = {
  "a question": 150,
  "a field": 100,
  "a button": 60,
  "a carousel's control": 60,
  "a tick box": 6,
};
const GROUND_OTHER: Least = {
  "a question": 20,
  "a field": 30,
  "a button": 16,
  "a carousel's control": 8,
  "a link": 20,
};

/** The pages, and how many of each kind of control there are to read on them at least. */
const PAGES: readonly { site: FixtureSite; path: string; least: Least }[] = [
  ...GROUND_SITES.flatMap((site) =>
    site.pages.map((path) => ({
      site,
      path,
      least: path === "index.html" ? GROUND_INDEX : GROUND_OTHER,
    })),
  ),
  ...[...MARKS_SITES, ...MARKS_THEMED_SITES].map((site) => ({
    site,
    path: "index.html",
    least: { "a button": 250, "a field": 60 },
  })),
  { site: CAROUSEL_SITE, path: "index.html", least: { "a carousel's control": 5 } },
  { site: JOINED_SITE, path: "index.html", least: { "a menu's link": 4, "a button": 4 } },
  {
    site: OWN_COMPONENT_SITE,
    path: "larger/index.html",
    least: { "a picture that opens larger": 2 },
  },
  { site: OWN_COMPONENT_SITE, path: "moving/index.html", least: { "a carousel's control": 2 } },
  {
    site: RINGS_SITE,
    path: "index.html",
    least: { "a link": TOUCHING.length * PICTURES, "a picture that opens larger": PICTURES },
  },
];

for (const { site, path, least } of PAGES) {
  test(`shows what the keyboard is on, whatever is behind it, in ${basename(site.dir)}/${path} (#3087)`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "export-chromium" && THEMED.includes(site),
      "Chromium reads every theme; the others, one",
    );
    await openSite(page, site, path);
    const { failures, read, measured, browsers } = await readRings(page);
    expect(failures).toEqual([]);
    // A line in the words' colour is told from what's behind it, where that's one colour.
    if (least === GROUND_OTHER) expect(measured).toBeGreaterThan(20);
    // Words on a fill of their own, by a component and Custom Code: a line in their colour is lost.
    // The component's plain link isn't one: daisyUI's `link` has a line in its words' colour.
    if (site === RINGS_SITE) expect(browsers).toBe(3);
    for (const [kind, count] of Object.entries(least)) {
      expect(read[kind as Kind] ?? 0, kind).toBeGreaterThanOrEqual(count);
    }
  });
}

/**
 * What's wrong with the fields on the page, and how many it has: each is filled, with an edge that's
 * told from its fill.
 */
async function readFields(page: Page) {
  const pixel = await colourReader(page);
  const fields = await page.evaluate(
    (pixel) =>
      [...document.querySelectorAll(".input, .textarea, .select, .checkbox")]
        .filter((field) => field.checkVisibility())
        .map((field) => {
          const { backgroundColor, borderTopColor, borderTopWidth } = getComputedStyle(field);
          const [fill, edge] = [pixel(backgroundColor), pixel(borderTopColor)];
          const solid = fill[3] === 255 && edge[3] === 255;
          const section = field.closest("section, footer")?.className.split(" ").slice(0, 2);
          return {
            fill,
            edge,
            solid,
            width: borderTopWidth,
            where: `${field.className} in ${section}`,
          };
        }),
    pixel,
  );
  const srgb = ([r, g, b]: readonly number[]) => ({
    r: (r ?? 0) / 255,
    g: (g ?? 0) / 255,
    b: (b ?? 0) / 255,
  });
  const failures = fields.flatMap(({ fill, edge, solid, width, where }) => {
    const contrast = srgbContrast(srgb(edge), srgb(fill));
    return solid && Number.parseFloat(width) >= 1 && contrast >= AA_LARGE
      ? []
      : [`${where}: ${width} at ${contrast.toFixed(2)}:1${solid ? "" : ", see-through"}`];
  });
  return { failures: [...new Set(failures)], read: fields.length };
}

for (const site of [...GROUND_SITES, ...MARKS_SITES]) {
  test(`draws an edge round every field that's told from what's in it, in ${basename(site.dir)} (#3093)`, async ({
    page,
  }) => {
    await openSite(page, site, "index.html");
    const fields = await readFields(page);
    expect(fields.read).toBeGreaterThan(10);
    expect(fields.failures).toEqual([]);
  });
}

for (const title of TOUCHING) {
  test(`draws the whole ring of a picture that others touch, in a Gallery's ${title} (#3087)`, async ({
    page,
  }) => {
    await openSite(page, RINGS_SITE, "index.html");
    const link = page.getByRole("link", { name: `${title} 4` });
    await page.keyboard.press("Tab");
    await link.focus();
    await link.evaluate((each) => each.scrollIntoView({ block: "center" }));
    const box = await link.boundingBox();
    if (box === null) throw new Error("The picture isn't drawn");
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    // Light, dark and light again, going out from the middle of each side. The pictures are black.
    const lines = [1, 3, 5].flatMap((out) => [
      [x, box.y - out] as const,
      [box.x + box.width + out - 1, y] as const,
      [x, box.y + box.height + out - 1] as const,
      [box.x - out, y] as const,
    ]);
    const [light, dark] = [Array(4).fill([255, 255, 255]), Array(4).fill([0, 0, 0])];
    expect(await screenColours(page, lines)).toEqual([...light, ...dark, ...light]);
  });
}

test.describe("with motion on", () => {
  test.use({ motion: true, reducedMotion: "no-preference" });

  test("shows the whole ring at once on a button with a Shadow (#3087)", async ({ page }) => {
    await openSite(page, RINGS_SITE, "index.html");
    await page.keyboard.press("Tab");
    const changing = await page.getByRole("link", { name: "With a shadow" }).evaluate((each) => {
      const rest = getComputedStyle(each).boxShadow;
      (each as HTMLElement).focus();
      const { boxShadow, transitionDuration } = getComputedStyle(each);
      const running = each.getAnimations().map((one) => (one as CSSTransition).transitionProperty);
      return { rest, now: boxShadow, transitionDuration, running };
    });
    expect(changing.transitionDuration).toContain("0.2s");
    expect(changing.now).not.toBe(changing.rest);
    expect(changing.running).not.toContain("box-shadow");
  });
});

test("lets the site's own stylesheet draw a ring of its own (#3087)", async ({ page }) => {
  await openSite(page, MARKS_SITES[0] ?? JOINED_SITE, "index.html");
  await page.addStyleTag({
    content: ".btn:focus-visible { outline: 4px dotted red; box-shadow: none; }",
  });
  const button = page.locator("main .btn:visible").first();
  await page.keyboard.press("Tab");
  await button.focus();
  await expect(button).toHaveCSS(
    "outline",
    /rgb\(255, 0, 0\) dotted 4px|4px dotted rgb\(255, 0, 0\)/,
  );
  await expect(button).toHaveCSS("box-shadow", "none");
});
