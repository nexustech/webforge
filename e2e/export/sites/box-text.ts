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

/** The titles of the sections whose Background changes when hovered. */
export const HOVERED = ["Main when hovered", "Main until hovered", "A shade when hovered"] as const;

/** The colour the site's own stylesheet gives a section with each class, plainly and marked. */
export const STYLED = {
  color: "rgb(255, 215, 0)",
  plain: "own-colour",
  marked: "own-colour-important",
  /** On a section with no Background, where it shows. */
  free: "own-colour-free",
} as const;

/** The pages {@link groundSite} exports that are read as they are; the others have their tests. */
const GROUND_PAGES = ["index.html", "grounds.html", "shades.html", "elements.html"] as const;

/** Everything on a Background someone chose, for a section or for an element, in `theme` (#2974). */
const groundSite = (theme: string): FixtureSite & { readonly pages: readonly string[] } => ({
  title: `export every section and element on a chosen Background, in ${theme} (#2974)`,
  dir: siteDir(`text-ground-${theme}`),
  pages: GROUND_PAGES,
  async build(dir) {
    const { everythingOnBackgrounds, OWN_COLOUR, themeNamed } = await import(
      "../box-text-pages.js"
    );
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no pages");
    const made = everythingOnBackgrounds(
      await siteComponents(),
      HOVERED,
      [STYLED.plain, STYLED.marked, STYLED.free],
      STYLED.free,
    );
    const pages = await exportThroughPipeline(
      {
        ...sample,
        // Links underlined on hover only are Brand, until they're on a Background of their own.
        theme: { ...themeNamed(theme), links: { underline: "hover" }, ownColors: [OWN_COLOUR] },
        media: [],
        documents: [],
        formService: { kind: "formspree", formId: "xyzAbc12" },
        code: {
          css: `.${STYLED.plain}, .${STYLED.free} { color: ${STYLED.color}; }\n.${STYLED.marked} { color: ${STYLED.color} !important; }`,
          js: "",
          head: "",
          bodyEnd: "",
        },
        pages: Object.entries(made).map(([path, content]) => ({
          ...home,
          id: path === "index" ? home.id : path,
          path,
          doc: { root: { props: {} }, content },
        })),
      },
      dir,
    );
    expect(pages).toEqual(expect.arrayContaining([...GROUND_PAGES, "hovered.html", "styled.html"]));
  },
});

/** One theme with filled buttons, which every browser reads, and a dark one with outlined ones. */
export const GROUND_SITES = [groundSite("studio"), groundSite("darkroom")] as const;
