import { join } from "node:path";
import { expect } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { blackPng, sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/** The title each Hero has: a long one, in the language with the longest words. */
const TITLE = "Geschwindigkeitsbegrenzungen für Handwerksbäckereien";

const hero = (props: Readonly<Record<string, unknown>>) =>
  testNode("Hero", "hero", {
    title: TITLE,
    text: "Sourdough, cakes and pastries.",
    alignment: "left",
    image: { mediaId: "photo", alt: "Loaves" },
    ...props,
  });

const half = { variant: "split", imageFit: "half" };
const inset = { variant: "background", imageFit: "inset" };

/** Each folder: the Header's Background, and its Hero's own props. */
const VARIANTS = {
  half: ["own", half],
  "half-screen": ["own", { ...half, height: "screen" }],
  // Space inside the same on both sides, by name.
  "half-even-m": ["own", { ...half, padding: { left: "m", right: "m" } }],
  "half-even-l": ["own", { ...half, padding: { left: "l", right: "l" } }],
  "half-even-xl": ["own", { ...half, padding: { left: "xl", right: "xl" } }],
  // Space inside far wider on one side than the other: a size, and px as a dragged handle sets it.
  "half-left-xl": ["own", { ...half, padding: { left: "xl", right: "none" } }],
  "half-left-200": ["own", { ...half, padding: { left: 200 } }],
  "half-left-computer": [
    "own",
    { ...half, padding: { $responsive: { desktop: { left: 300 }, tablet: { left: "s" } } } },
  ],
  "half-right-200": ["own", { ...half, padding: { right: 200 } }],
  "half-joined": ["section", { ...half, height: "screen" }],
  "inset-screen": ["section", { ...inset, height: "screen" }],
  "inset-reversed": ["section", { ...inset, height: "screen", colors: "inverse" }],
} as const;

/** One of the site's folders. */
export type HeroFit = keyof typeof VARIANTS;

/**
 * A home page opening with a Hero whose image fills its half (#1587) or is inset behind its text
 * (#1588), under a Header with its own band or set to join the first section, and a section after.
 */
export const HERO_IMAGE_FIT_SITE: FixtureSite = {
  title: "export pages opening with a Hero's image filling its half, and inset (#1587, #1588)",
  dir: siteDir("hero-image-fit"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    const [header, ...rest] = sample.layout.header;
    if (home === undefined || header === undefined) throw new Error("The fixture site has no home");
    const after = testNode("TextSection", "story", {
      title: "Our story",
      text: "<p>Since 1998.</p>",
      contentWidth: "wide",
    });
    // Small, so each export makes one file of it: only where it shows is checked here.
    const data = blackPng(600, 400);
    for (const [folder, [background, props]] of Object.entries(VARIANTS)) {
      const pages = await exportThroughPipeline(
        {
          ...sample,
          media: [{ id: "photo", name: "photo", mimeType: "image/png", data }],
          documents: [],
          layout: {
            ...sample.layout,
            header: [{ ...header, props: { ...header.props, background } }, ...rest],
          },
          pages: [{ ...home, doc: { root: { props: {} }, content: [hero(props), after] } }],
        },
        join(dir, folder),
      );
      expect(pages).toContain("index.html");
    }
  },
};
