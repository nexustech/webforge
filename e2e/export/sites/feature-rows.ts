import { expect } from "@playwright/test";
import { blackPng, sampleSite } from "@webforge/test-utils";
import { rowsSection } from "../../feature-rows.js";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

const FOUR = [true, false, true, true];

/** A page of Features sections in rows (#1635), each with its second feature without an image. */
export const FEATURE_ROWS_SITE: FixtureSite = {
  title: "export a page of Features in rows (#1635)",
  dir: siteDir("feature-rows"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [{ id: "photo", name: "photo", mimeType: "image/png", data: blackPng(1440, 900) }],
        documents: [],
        pages: [
          {
            ...home,
            doc: {
              root: { props: {} },
              content: [
                rowsSection("Plain", FOUR),
                rowsSection("Browser", FOUR, { frame: "browser", firstImageRight: true }),
                rowsSection("Phone", FOUR, { frame: "phone", contentWidth: "narrow" }),
                rowsSection("Even space", FOUR, { padding: { left: "l", right: "l" } }),
                rowsSection("Uneven space", FOUR, { padding: { left: 160, right: "none" } }),
                rowsSection("Full", FOUR, { contentWidth: "full" }),
              ],
            },
          },
        ],
      },
      dir,
    );
    expect(pages).toContain("index.html");
  },
};
