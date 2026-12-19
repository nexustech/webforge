import { expect } from "@playwright/test";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * The fixture's home and About pages with the Header joined to each page's
 * first section (HH-1).
 */
export const JOINED_SITE: FixtureSite = {
  title: "export a site whose Header joins each page's first section (HH-1)",
  dir: siteDir("joined"),
  async build() {
    const sample = sampleSite();
    // Its pages without their files, through the pipeline alone: only the Header and the first
    // section matter here. The home page opens with a Hero whose text is over its picture, on
    // Neutral without it; the About page with its Hero beside its picture, on the second surface.
    const [header, ...rest] = sample.layout.header;
    if (header === undefined) throw new Error("No Header");
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        layout: {
          ...sample.layout,
          // An Announcement bar above it, which stays a solid band (6.4).
          header: [
            {
              type: "AnnouncementBar",
              props: { id: "news", text: "Closed 24–26 December", lastDay: "2099-12-31" },
            },
            { ...header, props: { ...header.props, background: "section" } },
            ...rest,
          ],
        },
        pages: sample.pages.map((page) =>
          page.path !== "index"
            ? page
            : {
                ...page,
                doc: {
                  ...page.doc,
                  content: page.doc.content.map((node) =>
                    node.type === "Hero"
                      ? { ...node, props: { ...node.props, variant: "background" } }
                      : node,
                  ),
                },
              },
        ),
      },
      JOINED_SITE.dir,
    );
    expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
  },
};
