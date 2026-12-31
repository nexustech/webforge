import type { NodeDoc } from "@webforge/model";
import { ownDrawingKey } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { blackPng, sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

const CARD = testComponent("filledcard000000", {
  label: "Filled card",
  place: "section",
  fields: { photo: { kind: "media", label: "Picture" } },
  defaults: {},
});
const OWN = testNode(CARD.type, "own", { photo: { mediaId: "photo-0", alt: "As wide as it is" } });

/** Words on a fill of their own, as a component or a pasted widget writes a button. */
const FILLED = "inline-block rounded bg-primary px-6 py-3 text-primary-content";

/** What the hidden view gives for {@link OWN}. */
const DRAWING = {
  html: `<div class="space-y-4 p-4">
    <h2>Filled</h2>
    <a href="#own" class="${FILLED}">Book now</a>
    <details><summary class="${FILLED}">More times</summary><p>By phone.</p></details>
    <p><a href="#own" class="link">Read more</a></p>
    <div class="flex"><img data-wf-field="photo" data-wf-behaviour="lightbox" sizes="200px" class="h-auto w-auto"><p>Beside it</p></div>
  </div>`,
};

/** How many pictures each Gallery has: more than a row, so one is between others on every side. */
export const PICTURES = 9;

const gallery = (title: string, variant: string): NodeDoc =>
  testNode("Gallery", title, {
    title,
    variant,
    across: "3",
    gap: "none",
    images: Array.from({ length: PICTURES }, (_, at) =>
      testNode("GalleryImage", `${title}-${at}`, {
        image: { mediaId: `photo-${at}`, alt: `${title} ${at}` },
      }),
    ),
  });

/** The Galleries whose pictures touch, by title. */
export const TOUCHING = ["Grid", "Natural"] as const;

/** The Gallery whose strip would cut a ring drawn round a picture, so each is inside it (#1667). */
const IN_A_ROW = "Row";

/** Controls whose ring something could hide (#3087): words on a fill, neighbours, a chosen Shadow. */
export const RINGS_SITE: FixtureSite = {
  title: "export a page of controls whose ring something could hide (#3087)",
  dir: siteDir("rings"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    const { id, type, contract, descriptor } = CARD;
    await exportThroughPipeline(
      {
        ...sample,
        media: Array.from({ length: PICTURES }, (_, at) => ({
          id: `photo-${at}`,
          name: `photo-${at}`,
          mimeType: "image/png",
          // Each a different size, as the same bytes would be one file.
          data: blackPng(600 + at, 400),
        })),
        documents: [],
        components: { [id]: { id, type, contract, descriptor } },
        drawings: { [ownDrawingKey(CARD, OWN.props)]: DRAWING },
        pages: [
          {
            ...home,
            doc: {
              root: { props: {} },
              content: [
                gallery(TOUCHING[0], "grid"),
                gallery(TOUCHING[1], "masonry"),
                gallery(IN_A_ROW, "row"),
                OWN,
                testNode("Section", "code", {
                  content: [
                    testNode("CustomCode", "widget", {
                      code: `<button type="button" class="${FILLED}">Book a table</button>`,
                    }),
                    testNode("Button", "shadow", {
                      label: "With a shadow",
                      link: { kind: "url", href: "https://example.com/" },
                      lookShadow: "large",
                    }),
                  ],
                }),
              ],
            },
          },
        ],
      },
      dir,
    );
  },
};
