import { expect } from "@playwright/test";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteComponents, siteDir } from "./site.js";

/** The title of the section whose Accordion has a Text colour on a phone only. */
export const PHONE_ONLY = "Phone only";

/**
 * A page of every box a component draws, over a picture with a Neutral overlay, in `theme`. A site
 * for each theme, so each is exported in a step of its own, well inside its limit.
 */
const boxTextSite = (theme: string): FixtureSite => ({
  title: `export every section and element over a picture with a Neutral overlay, in ${theme} (#2965)`,
  dir: siteDir(`box-text-${theme}`),
  async build(dir) {
    // Loaded only when it's built, as the pipeline is (`site.ts`).
    const { everythingOverAPicture, themeNamed } = await import("../box-text-pages.js");
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no pages");
    const content = everythingOverAPicture(await siteComponents(), PHONE_ONLY);
    const pages = await exportThroughPipeline(
      {
        ...sample,
        theme: themeNamed(theme),
        // The pictures are gone from Media, which leaves each section's text its overlay's colour:
        // the boxes' own surfaces are what's read, so none is encoded.
        media: [],
        documents: [],
        formService: { kind: "formspree", formId: "xyzAbc12" },
        pages: [{ ...home, doc: { root: { props: {} }, content } }],
      },
      dir,
    );
    expect(pages).toContain("index.html");
  },
});

/** The site every browser reads. */
export const BOX_TEXT_SITE = boxTextSite("studio");

/** Those Chromium reads too: with {@link BOX_TEXT_SITE}, flat, outlined and raised cards, light and dark. */
export const BOX_TEXT_THEMED_SITES = ["clarity", "workshop", "darkroom", "atelier", "harbour"].map(
  boxTextSite,
);
