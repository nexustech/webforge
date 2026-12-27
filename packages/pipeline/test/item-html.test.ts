import type { SitePage, SiteSnapshot } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { beforeAll, describe, expect, it } from "vitest";
import { plannedImage } from "../src/images.js";
import { itemHtml } from "../src/item-html.js";
import { loadNodeResources } from "../src/node-resources.js";
import { buildSite } from "../src/site-build/run.js";
import type { BuiltSite } from "../src/site-build/types.js";

// Timeouts (#1052): these tests load the pipeline's Node resources (Tailwind, the image codecs, the
// fonts) and build sites with them, which takes seconds alone and several times that on a busy
// machine. Each sets its own timeout, scaled to the run (ADR 0014).

let built: BuiltSite;

beforeAll(async () => {
  built = await buildSite(sampleSite(), siteLibrary, await loadNodeResources());
}, scaledTestTimeout(60_000));

/** The sample site's hero photo's size in Media. */
const SIZES = new Map([["hero-photo", { width: 1600, height: 1000 }]]);

/** HTML without the whitespace formatting puts between tags. */
const flat = (html: string) => html.replace(/>\s+</g, "><").trim();

const page = (path: string) => flat(new TextDecoder().decode(built.files.get(path)));

describe("itemHtml (3.14)", () => {
  it("writes an item as the export does: its picture, links and first-section loading", () => {
    const hero = itemHtml(sampleSite(), siteLibrary, SIZES, "home", "hero");
    const intro = itemHtml(sampleSite(), siteLibrary, SIZES, "home", "intro");
    const about = itemHtml(sampleSite(), siteLibrary, SIZES, "about", "about");

    for (const [html, path] of [
      [hero, "index.html"],
      [intro, "index.html"],
      [about, "about.html"],
    ] as const) {
      expect(html).toBeDefined();
      expect(page(path)).toContain(flat(html ?? ""));
    }
    // Readable, as the export is (X4).
    expect(hero?.split("\n").length).toBeGreaterThan(3);
    expect(hero).toContain('fetchPriority="high"');
    expect(about).toContain("files/price-list.pdf");
  });

  it("draws an item in the colour of the text round it, as the page does (#2974)", () => {
    const sample = sampleSite();
    const heading = {
      type: "Heading",
      props: { id: "title", text: "Hours", lookBackground: "primary" },
    };
    const drawn = (section: object) => {
      const content = [{ type: "Section", props: { id: "band", ...section, content: [heading] } }];
      const site = {
        ...sample,
        pages: sample.pages.map((each) =>
          each.id === "home" ? { ...each, doc: { ...each.doc, content } } : each,
        ),
      };
      return itemHtml(site, siteLibrary, SIZES, "home", "title");
    };

    expect(drawn({})).toContain("text-primary-content!");
    // A Text colour chosen for its section wins, as on the page.
    expect(drawn({ lookColor: "accent" })).not.toContain("text-primary-content!");
  });

  it("names the file for across the window for a section, never for an item inside one (#2812)", () => {
    const sample = sampleSite();
    const photo = { mediaId: "hero-photo" };
    const inside = (id: string) => ({ type: "Image", props: { id, image: photo, width: "full" } });
    const site = {
      ...sample,
      pages: sample.pages.map((each) =>
        each.id !== "home"
          ? each
          : {
              ...each,
              doc: {
                root: { props: {} },
                content: [
                  {
                    type: "TextSection",
                    props: { id: "band", title: "x", backgroundImage: photo },
                  },
                  {
                    type: "Section",
                    props: { id: "wide", contentWidth: "wide", content: [inside("picture")] },
                  },
                ],
              },
            },
      ),
    };
    const large = new Map([["hero-photo", { width: 3000, height: 2000 }]]);
    const html = (nodeId: string) => itemHtml(site, siteLibrary, large, "home", nodeId);

    expect(html("band")).toContain("-2560.webp");
    // Its section is Wide, so the export makes no such file for it.
    expect(html("wide")).not.toContain("-2560.");
    expect(html("picture")).toContain("-1920.webp");
    expect(html("picture")).not.toContain("-2560.");
  });

  it("finds an item in the Header the page shows", () => {
    expect(page("index.html")).toContain(
      flat(itemHtml(sampleSite(), siteLibrary, SIZES, "home", "header") ?? "missing"),
    );
  });

  it("writes a section in a Footer column in its column form, as the export does (5.39)", () => {
    const site = sampleSite();
    const footer = site.layout.footer.find((node) => node.type === "Footer");
    const [column] = (footer?.props.columns ?? []) as { props: { content: unknown[] } }[];
    if (column === undefined) throw new Error("no Footer column");
    column.props.content.push({
      type: "ContactDetails",
      props: { id: "visit", title: "Visit us", text: "<p>Hi</p>" },
    });

    const html = itemHtml(site, siteLibrary, SIZES, "home", "visit") ?? "missing";
    expect(flat(html)).toMatch(/^<div class="site-contact space-y-4"><h2/);
  });

  it("draws an item in its column form only where it's in the Footer (#2322)", () => {
    // A Footer column's section sharing an id with one of the page's own sections: the page's
    // section, found first, is drawn as the page draws it.
    const site = sampleSite();
    const alone = itemHtml(site, siteLibrary, SIZES, "home", "fresh");
    const footer = site.layout.footer.find((node) => node.type === "Footer");
    const [column] = (footer?.props.columns ?? []) as { props: { content: unknown[] } }[];
    if (column === undefined) throw new Error("no Footer column");
    column.props.content.push({
      type: "ContactDetails",
      props: { id: "fresh", title: "Visit us", text: "<p>Hi</p>" },
    });

    expect(itemHtml(site, siteLibrary, SIZES, "home", "fresh")).toBe(alone);
  });

  it("moves a page's own section with the theme's Animations, not the Header's sections (#2183)", () => {
    const sample = sampleSite();
    const bar = {
      type: "AnnouncementBar",
      props: { ...siteLibrary.components.AnnouncementBar?.defaults, id: "bar", entrance: "theme" },
    };
    const site = {
      ...sample,
      theme: { ...sample.theme, animations: "lively" as const },
      layout: { ...sample.layout, header: [bar, ...sample.layout.header] },
    };
    const entrance = (nodeId: string) =>
      itemHtml(site, siteLibrary, SIZES, "home", nodeId)?.match(/data-wf-entrance="(\w+)"/)?.[1];

    expect(entrance("intro")).toBe("slideUp");
    expect(entrance("bar")).toBeUndefined();
  });

  it("writes nothing for a hidden item, and gives up on an unknown page or item", () => {
    const site = sampleSite();
    const home = site.pages.find((each) => each.id === "home");
    if (home === undefined) throw new Error("no home page");
    const [hero, ...rest] = home.doc.content;
    if (hero === undefined) throw new Error("no hero");
    const hidden = {
      ...site,
      pages: site.pages.map((each) =>
        each === home
          ? {
              ...each,
              doc: {
                ...each.doc,
                content: [{ ...hero, props: { ...hero.props, hidden: true } }, ...rest],
              },
            }
          : each,
      ),
    };

    expect(itemHtml(hidden, siteLibrary, SIZES, "home", "hero")).toBe("");
    expect(itemHtml(site, siteLibrary, SIZES, "nowhere", "hero")).toBeUndefined();
    expect(itemHtml(site, siteLibrary, SIZES, "home", "nothing")).toBeUndefined();
  });
});

describe("itemHtml draws an item as renderPage draws its region (#2322)", () => {
  /** A section inside the Section `intro`, following the theme's Animations where it's drawn alone. */
  const inner = {
    type: "CallToAction",
    props: { ...siteLibrary.components.CallToAction?.defaults, id: "inner", entrance: "theme" },
  };

  /**
   * The sample site with the theme's Animations on, `header` and `hero` as given, and {@link inner}
   * in its Section `intro`.
   */
  function variant(header: Record<string, unknown>, hero: Record<string, unknown>): SiteSnapshot {
    const sample = sampleSite();
    return {
      ...sample,
      theme: { ...sample.theme, animations: "lively" },
      layout: {
        ...sample.layout,
        header: sample.layout.header.map((node) =>
          node.type === "Header" ? { ...node, props: { ...node.props, ...header } } : node,
        ),
      },
      pages: sample.pages.map((each) =>
        each.id === "home"
          ? {
              ...each,
              doc: {
                ...each.doc,
                content: each.doc.content.map((node) =>
                  node.props.id === "hero"
                    ? { ...node, props: { ...node.props, ...hero } }
                    : node.props.id === "intro"
                      ? {
                          ...node,
                          props: {
                            ...node.props,
                            content: [...(node.props.content as unknown[]), inner],
                          },
                        }
                      : node,
                ),
              },
            }
          : each,
      ),
    };
  }

  it.each([
    // The Header on the first section (HH-1).
    ["joined to its first section", variant({ background: "section" }, {})],
    // A first section filling the window under the Header's own band (HH-4).
    ["over a section filling the window", variant({}, { height: "screen" })],
  ])(
    "with the Header %s: the Header, the first section, an animating section, a section and an element inside it, and the Footer's",
    async (_, site) => {
      const built = await buildSite(site, siteLibrary, await loadNodeResources());
      const home = flat(new TextDecoder().decode(built.files.get("index.html")));
      for (const id of [
        "header",
        "hero",
        "intro",
        "inner",
        "intro-heading",
        "footer",
        "footer-menu",
      ]) {
        const html = itemHtml(site, siteLibrary, SIZES, "home", id);
        expect(html, id).toBeDefined();
        expect(home, id).toContain(flat(html ?? ""));
      }
      // Only the page's own sections move with the theme's Animations (#2183, 5.44): drawn alone,
      // the section inside one doesn't take their entrance, as it doesn't on the page.
      expect(itemHtml(site, siteLibrary, SIZES, "home", "intro")).toContain("data-wf-entrance");
      expect(itemHtml(site, siteLibrary, SIZES, "home", "inner")).not.toContain("data-wf-entrance");
    },
    scaledTestTimeout(60_000),
  );
});

describe("itemHtml: what the export leaves out (3.14)", () => {
  /** The sample site with its home page changed by `change`. */
  const withHome = (change: (home: SitePage) => SitePage) => {
    const site = sampleSite();
    return { ...site, pages: site.pages.map((page) => (page.id === "home" ? change(page) : page)) };
  };

  it("writes nothing for an item inside a hidden section", () => {
    const hidden = withHome((home) => ({
      ...home,
      doc: {
        ...home.doc,
        content: home.doc.content.map((node) =>
          node.props.id === "intro" ? { ...node, props: { ...node.props, hidden: true } } : node,
        ),
      },
    }));

    expect(itemHtml(hidden, siteLibrary, SIZES, "home", "intro-heading")).toBe("");
    expect(itemHtml(sampleSite(), siteLibrary, SIZES, "home", "intro-heading")).not.toBe("");
  });

  it("writes nothing for the Header or Footer on a page that hides it", () => {
    const hides = withHome((home) => ({ ...home, hideHeader: true, hideFooter: true }));

    expect(itemHtml(hides, siteLibrary, SIZES, "home", "header")).toBe("");
    expect(itemHtml(hides, siteLibrary, SIZES, "home", "footer")).toBe("");
    // The About page still shows them.
    expect(itemHtml(hides, siteLibrary, SIZES, "about", "footer")).toContain("<footer");
  });
});

describe("plannedImage (3.14)", () => {
  const item = {
    id: "photo",
    name: "cakes",
    mimeType: "image/jpeg",
    data: new Uint8Array(),
  } as const;

  it("names and sizes an image's files as the export does, the crop first", () => {
    const image = plannedImage(
      { ...item, crop: { x: 0, y: 0, width: 0.5, height: 1 } },
      { width: 2400, height: 1200 },
    );

    // Cut to 1200 × 1200, then at each width up to it.
    expect(image.width).toBe(1200);
    expect(image.height).toBe(1200);
    expect(image.src).toBe("assets/img/cakes-1200.jpg");
    expect(image.sources[0]?.srcset).toMatch(/^assets\/img\/cakes-\d+\.webp \d+w/);
    expect(image.fallback.type).toBe("image/jpeg");
  });

  it("takes a PNG's fallback to be a PNG, for its transparency", () => {
    const image = plannedImage({ ...item, mimeType: "image/png" }, { width: 300, height: 200 });

    expect(image.src).toBe("assets/img/cakes-300.png");
    expect(image.fallback.type).toBe("image/png");
  });
});
