import { expect } from "@playwright/test";
import { sampleSite, withEntrancesOnly } from "@webforge/test-utils";
import { CARD_ROW_SECTIONS, sameHeightTitle } from "../../card-rows.js";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * The fixture's home page with no entrance of its own anywhere, its theme's
 * Animations Lively and its "Fresh every day" Section set to None (5.44, MO-1).
 */
export const ANIMATED_SITE: FixtureSite = {
  title: "export a site whose theme moves its sections in (5.44, MO-1)",
  dir: siteDir("animated"),
  async build() {
    const sample = sampleSite();
    // No entrance of its own anywhere, so only the theme's moves a section; the page's own "Fresh
    // every day" Section is set to None.
    const still = { fresh: "none" };
    // After the home page's own sections, seven cards of Features and Pricing's plans, which Lively
    // brings in one after another (5.45).
    const staggered = CARD_ROW_SECTIONS.filter(
      (node) => node.props.title === sameHeightTitle(7) || node.type === "Pricing",
    );
    const homeId = sample.pages[0]?.id;
    const withCards = sample.pages.map((page) =>
      page.id === homeId
        ? { ...page, doc: { ...page.doc, content: [...page.doc.content, ...staggered] } }
        : page,
    );
    // Its pages without their files, through the pipeline alone: only the sections matter here.
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        pages: withEntrancesOnly(withCards, still),
        layout: withEntrancesOnly(sample.layout, still),
        theme: { ...sample.theme, animations: "lively" },
      },
      ANIMATED_SITE.dir,
    );
    expect(pages).toContain("index.html");
  },
};
