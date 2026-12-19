import { expect } from "@playwright/test";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * The fixture's pages with a Header that hides on the way down (HH-7).
 */
export const HIDING_HEADER_SITE: FixtureSite = {
  title: "export a site whose Header hides on the way down (HH-7)",
  dir: siteDir("hiding-header"),
  async build() {
    const sample = sampleSite();
    // Its pages without their files, through the pipeline alone: only the Header matters here.
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        layout: {
          ...sample.layout,
          header: sample.layout.header.map((node) =>
            node.type === "Header"
              ? { ...node, props: { ...node.props, sticky: true, scrollStyle: "hide" } }
              : node,
          ),
        },
      },
      HIDING_HEADER_SITE.dir,
    );
    expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
  },
};
