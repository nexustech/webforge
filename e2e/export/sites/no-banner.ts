import { expect } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * A one-page site with Google Analytics and the consent banner turned off
 * (#650).
 */
export const NO_BANNER_SITE: FixtureSite = {
  title: "export a site whose owner turned the consent banner off (#650)",
  dir: siteDir("no-banner"),
  async build() {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no pages");
    const heading: NodeDoc = { type: "Heading", props: { id: "welcome", text: "Welcome" } };
    // One page and no files, through the pipeline alone: only its analytics matter here.
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        pages: [{ ...home, doc: { root: { props: {} }, content: [heading] } }],
        analytics: { measurementId: "G-ABC123DEF4", consentBanner: false },
      },
      NO_BANNER_SITE.dir,
    );
    expect(pages).toContain("index.html");
  },
};
