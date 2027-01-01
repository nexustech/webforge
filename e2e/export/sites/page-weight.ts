import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testNode } from "@webforge/model/testing";
import { readTemplates } from "@webforge/templates/node";
import { sampleSite } from "@webforge/test-utils";
import { exportWeighed, type FixtureSite, siteDir } from "./site.js";

/** The file, beside the site's, with what Site Check says a phone downloads for each page. */
export const WEIGHTS_FILE = "weights.json";

const words = (times: number) => "<p>Bread, cakes and pies, baked every morning.</p>".repeat(times);

/**
 * A page whose weight is worked out as Site Check's *Page size on a phone* does (#2286), to compare
 * with what a browser loads: a photo at its top, others far below, one of them beside text, and
 * words in italics and with accents, which load font files of their own.
 */
export const PAGE_WEIGHT_SITE: FixtureSite = {
  title: "export a page of photos and words, and weigh it (#2286)",
  dir: siteDir("page-weight"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    const folder = readTemplates().find(({ template }) => template.id === "cafe");
    if (home === undefined || folder === undefined) throw new Error("No home page, or no Café");
    // Real photos: a plain colour's files are all but the same size whichever a browser picks.
    const photos = folder.images.slice(0, 3);
    if (photos.length < 3) throw new Error("The Café template has too few photos");
    const image = (at: number) => ({ mediaId: `photo-${at}`, alt: `Photo ${at}` });
    const weights = await exportWeighed(
      {
        ...sample,
        media: photos.map((photo, at) => ({
          id: `photo-${at}`,
          name: `photo-${at}`,
          mimeType: "image/jpeg",
          data: new Uint8Array(readFileSync(join(folder.imagesDir, photo.file))),
        })),
        documents: [],
        pages: [
          {
            ...home,
            doc: {
              root: { props: {} },
              content: [
                testNode("Hero", "top", { title: "Rosa's Bakery", image: image(0) }),
                testNode("Section", "text", {
                  content: [
                    testNode("Text", "words", { text: words(80) }),
                    testNode("Text", "slanted", { text: "<p><em>Crème brûlée, Łódź</em></p>" }),
                    testNode("Image", "below", { image: image(1) }),
                  ],
                }),
                testNode("Section", "end", {
                  content: [
                    testNode("Text", "more", { text: words(80) }),
                    testNode("Image", "last", { image: image(2) }),
                  ],
                }),
              ],
            },
          },
        ],
      },
      dir,
    );
    writeFileSync(join(dir, WEIGHTS_FILE), JSON.stringify(weights));
  },
};
