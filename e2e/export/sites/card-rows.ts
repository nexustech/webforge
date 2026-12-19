import { expect } from "@playwright/test";
import { sampleSite } from "@webforge/test-utils";
import { CARD_ROW_SECTIONS } from "../../card-rows.js";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * A page of every section that lays cards out in rows (#1372, #1511).
 */
export const CARD_ROWS_SITE: FixtureSite = {
  title: "export a page of every section with cards in rows (#1372, #1511)",
  dir: siteDir("card-rows"),
  async build() {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    // One page and no files, through the pipeline alone: only the rows of cards matter here.
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        pages: [{ ...home, doc: { root: { props: {} }, content: [...CARD_ROW_SECTIONS] } }],
      },
      CARD_ROWS_SITE.dir,
    );
    expect(pages).toContain("index.html");
  },
};
