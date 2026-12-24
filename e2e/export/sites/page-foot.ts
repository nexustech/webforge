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
const spaced = { top: "l", bottom: "l" };

/** Each page of the site, a folder of its own: its sections, and whether its Footer shows. */
const PAGES: Readonly<
  Record<string, { readonly content: readonly NodeDoc[]; readonly footer?: false }>
> = {
  band: { content: [text("story"), band] },
  // As `band` is, but taller than the window.
  "band-tall": { content: [...many, band] },
  "no-footer": { content: [text("story"), band], footer: false },
  "only-band": { content: [band] },
  plain: { content: [band, text("story")] },
  // Neighbours with space outside both, whose margins merge.
  margins: { content: [text("story", { margin: spaced }), text("more", { margin: spaced }), band] },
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
