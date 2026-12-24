import { join } from "node:path";
import { expect } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

const text = (id: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc => ({
  type: "TextSection",
  props: { id, title: `Our ${id}`, text: "<p>Since 1998.</p>", ...props },
});
const band = text("band", { colors: "inverse" });
const many = Array.from({ length: 12 }, (_, at) => text(`story-${at}`));
const heading = (id: string, margin: Readonly<Record<string, unknown>>): NodeDoc => ({
  type: "Heading",
  props: { id, text: id, level: "h2", margin },
});
/** A Section with no Space inside above and below, so its content's margins pass through it. */
const open = (id: string, content: readonly NodeDoc[]): NodeDoc => ({
  type: "Section",
  props: { id, padding: { top: "none", bottom: "none" }, content },
});
const OWN_STYLE = "<style>section { max-width: 60rem; margin: 0 auto; }</style>";
const spaced = { top: "l", bottom: "l" };

/** Each page of the site, a folder of its own: its sections, and whether its Footer shows. */
const PAGES: Readonly<
  Record<string, { readonly content: readonly NodeDoc[]; readonly footer?: false }>
> = {
  band: { content: [text("story"), band] },
  // As `band` is, but taller than the window.
  "band-tall": { content: [...many, band] },
  "no-footer": { content: [text("story"), band], footer: false },
  // Space outside set back to None, and to 0 px, above the band.
  none: {
    content: [text("story"), { ...band, props: { ...band.props, margin: { top: "none" } } }],
  },
  "zero-px": {
    content: [text("story"), { ...band, props: { ...band.props, margin: { top: 0 } } }],
  },
  "only-band": { content: [band] },
  plain: { content: [band, text("story")] },
  // Neighbours with space outside both, whose margins merge.
  margins: { content: [text("story", { margin: spaced }), text("more", { margin: spaced }), band] },
  // The site's own code, in an element, centres every section.
  code: {
    content: [
      {
        type: "Section",
        props: {
          id: "holds",
          content: [{ type: "CustomCode", props: { id: "own", code: OWN_STYLE } }],
        },
      },
      text("story"),
      band,
    ],
  },
  // Margins from the Advanced tab: a section centred, and space above the band.
  classes: {
    content: [
      text("story", { advanced: { className: "mx-auto max-w-4xl" } }),
      { ...band, props: { ...band.props, advanced: { className: "mt-8" } } },
    ],
  },
  // Two headings' margins, merged through their Sections.
  through: {
    content: [
      open("one", [heading("Above", { bottom: "l" })]),
      open("two", [heading("Below", { top: "l" })]),
      band,
    ],
  },
};

/** Short pages, and a tall one, for what's between a page's last section and its Footer (#2809). */
export const PAGE_FOOT_SITE: FixtureSite = {
  title: "export short pages that end in a coloured section (#2809)",
  dir: siteDir("page-foot"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    for (const [folder, { content, footer }] of Object.entries(PAGES)) {
      const pages = await exportThroughPipeline(
        {
          ...sample,
          media: [],
          documents: [],
          pages: [
            {
              ...home,
              ...(footer === false ? { hideFooter: true } : {}),
              doc: { root: { props: {} }, content: [...content] },
            },
          ],
        },
        join(dir, folder),
      );
      expect(pages).toContain("index.html");
    }
  },
};
