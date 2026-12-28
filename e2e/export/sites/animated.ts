import { expect } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { sampleSite, withEntrancesOnly } from "@webforge/test-utils";
import { CARD_ROW_SECTIONS, sameHeightTitle } from "../../card-rows.js";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/** Enough testimonials for a wall to have columns. */
const WALL = testNode("Testimonials", "wall", {
  title: "A wall",
  variant: "wall",
  contentWidth: "wide",
  items: Array.from({ length: 5 }, (_, index) =>
    testNode("Testimonial", `wall-${index + 1}`, {
      quote: "Lovely.",
      name: `Customer ${index + 1}`,
    }),
  ),
});

/**
 * The fixture's home page with no entrance of its own anywhere, its theme's Animations Lively and
 * its "Fresh every day" Section set to None (5.44, MO-1). Pricing has a Long delay (#2153), and
 * the seven cards of Features a slow, springy shadow when hovered (#2572). Last is a wall (#1601).
 */
export const ANIMATED_SITE: FixtureSite = {
  title: "export a site whose theme moves its sections in (5.44, MO-1)",
  dir: siteDir("animated"),
  async build(dir) {
    const sample = sampleSite();
    // No entrance of its own anywhere, so only the theme's moves a section; the page's own "Fresh
    // every day" Section is set to None.
    const still = { fresh: "none" };
    // After the home page's own sections, seven cards of Features and Pricing's plans, which Lively
    // brings in one after another (5.45). Pricing's wait for its section's own Delay (#2153).
    const staggered = CARD_ROW_SECTIONS.filter(
      (node) => node.props.title === sameHeightTitle(7) || node.type === "Pricing",
    ).map((node) => ({
      ...node,
      props: {
        ...node.props,
        ...(node.type === "Pricing"
          ? { entranceDelay: "long" }
          : { hover: "shadow", hoverSpeed: "slow", hoverEasing: "springy" }),
      },
    }));
    const homeId = sample.pages[0]?.id;
    const animatedPages = withEntrancesOnly(sample.pages, still).map((page) =>
      page.id === homeId
        ? { ...page, doc: { ...page.doc, content: [...page.doc.content, ...staggered, WALL] } }
        : page,
    );
    // Its pages without their files, through the pipeline alone: only the sections matter here.
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        pages: animatedPages,
        layout: withEntrancesOnly(sample.layout, still),
        theme: { ...sample.theme, animations: "lively" },
      },
      dir,
    );
    expect(pages).toContain("index.html");
  },
};
