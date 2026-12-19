import { expect } from "@playwright/test";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * The fixture's home and About pages with a logo and a logo for dark
 * backgrounds, the Header joined to each page's first section and staying at the top (HH-2).
 */
export const LOGO_ON_DARK_SITE: FixtureSite = {
  title: "export a site with a logo for dark backgrounds, its Header joined and sticky (HH-2)",
  dir: siteDir("logo-on-dark"),
  async build() {
    const sample = sampleSite();
    // The home page opens with a Hero over its picture, under the Hero's dark overlay; the About page
    // with its Hero beside its picture, on the theme's light second surface. The two logos are the
    // fixture's photo under two names, so each has its own files.
    const [photo] = sample.media;
    const [header, ...rest] = sample.layout.header;
    if (photo === undefined || header === undefined) throw new Error("No photo or Header");
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [
          { ...photo, id: "logo", name: "logo" },
          { ...photo, id: "logo-light", name: "logo-light" },
          photo,
        ],
        documents: [],
        logo: "logo",
        logoOnDark: "logo-light",
        layout: {
          ...sample.layout,
          header: [
            {
              ...header,
              props: {
                ...header.props,
                background: "section",
                sticky: true,
                scrollStyle: "shadow",
                logoPlace: "instead",
              },
            },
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
      LOGO_ON_DARK_SITE.dir,
    );
    expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
  },
};
