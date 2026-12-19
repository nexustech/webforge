import { expect } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * The fixture's home and About pages with an Announcement bar above the
 * Header (6.4).
 */
export const ANNOUNCEMENT_SITE: FixtureSite = {
  title: "export a site with an Announcement bar above the Header (6.4)",
  dir: siteDir("announcement"),
  async build() {
    const sample = sampleSite();
    // Its pages without their files, through the pipeline alone: only the bar matters here. Its last
    // day is far off, so it shows until a test sets the clock past it.
    const bar: NodeDoc = {
      type: "AnnouncementBar",
      props: {
        id: "news",
        text: "Closed 24–26 December",
        lastDay: "2099-12-31",
        padding: { top: "none", bottom: "none" },
        contentWidth: "full",
      },
    };
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        layout: { ...sample.layout, header: [bar, ...sample.layout.header] },
      },
      ANNOUNCEMENT_SITE.dir,
    );
    expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
  },
};
