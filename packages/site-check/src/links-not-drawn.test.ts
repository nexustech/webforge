import type { CollectionId, NodeDoc, PageId, SiteDoc } from "@webforge/model";
import { testImage, testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { publishGate } from "./publish-gate.js";
import {
  altTextRule,
  brokenLinksRule,
  draftLinksRule,
  leftOutLinksRule,
  placeholdersRule,
  unpublishedLinksRule,
} from "./rules/content.js";
import { underlinedTextRule } from "./rules/look.js";
import { DRAFT, findIn, withDraft } from "./test-site.test-helper.js";
import type { CheckRule } from "./types.js";

// A link that is on no page is nothing to fix (#3032): the export leaves it out, and the Edit panel
// doesn't show its field where it is, so nothing on screen would say what to change.

const BLOG = "blog" as CollectionId;

/** A site with a draft page, a section set to Don't publish, something a build leaves out, and a
 * Blog of one post. */
function siteWith(): SiteDoc {
  const site = withDraft(
    testSite(
      [
        testNode("Section", "off", { hidden: true, advanced: { anchorId: "soups" }, content: [] }),
        testNode("NoSuchComponent", "unknown", { advanced: { anchorId: "price" } }),
      ],
      { media: { photo: testImage("photo", { alt: "" }) } as SiteDoc["media"] },
    ),
  );
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const post = "post" as PageId;
  return {
    ...site,
    collections: {
      [BLOG]: {
        id: BLOG,
        preset: "blog",
        name: "Blog",
        folder: "blog",
        fields: [],
        design: { before: [], after: [] },
      },
    },
    pages: {
      ...site.pages,
      [post]: {
        ...home,
        id: post,
        slug: "post",
        folder: "blog",
        collection: BLOG,
        doc: { root: { props: {} }, content: [] },
      },
    },
    pageOrder: [...site.pageOrder, post],
  };
}

/** Each rule that reads links, with what a link it lists goes to on `home`. */
const RULES: readonly (readonly [string, CheckRule, (home: PageId) => object])[] = [
  ["a page that's gone", brokenLinksRule, () => ({ kind: "page", pageId: "gone" })],
  ["a draft page", draftLinksRule, () => ({ kind: "page", pageId: DRAFT })],
  [
    "something a build leaves out",
    leftOutLinksRule,
    (home) => ({ kind: "page", pageId: home, anchor: "price" }),
  ],
  [
    "a section not published",
    unpublishedLinksRule,
    (home) => ({ kind: "page", pageId: home, anchor: "soups" }),
  ],
  ["an example", placeholdersRule, () => ({ kind: "url", href: "https://example.com" })],
];

/** `nodes` in a design, or on a page, given the site's home page. */
const placed = (where: "design" | "page", nodes: (home: PageId) => NodeDoc[]): SiteDoc => {
  const site = siteWith();
  const home = site.homePageId;
  const post = site.pages["post" as PageId];
  const blog = site.collections[BLOG];
  if (post === undefined || blog === undefined) throw new Error("no Blog");
  return where === "page"
    ? {
        ...site,
        pages: {
          ...site.pages,
          [post.id]: { ...post, doc: { ...post.doc, content: nodes(home) } },
        },
      }
    : {
        ...site,
        collections: { [BLOG]: { ...blog, design: { before: nodes(home), after: [] } } },
      };
};

describe("a picture's link in a Blog's design (#3032)", () => {
  const picture = (link: object): NodeDoc[] => [
    testNode("Image", "pic", { image: { mediaId: "photo" }, link }),
  ];
  const gallery = (link: object): NodeDoc[] => [
    testNode("Gallery", "gallery", {
      items: [testNode("GalleryImage", "pic", { image: { mediaId: "photo" }, link })],
    }),
  ];

  describe.each([
    ["an Image", picture],
    ["a Gallery's picture", gallery],
  ])("of %s", (_what, nodes) => {
    it.each(RULES)("to %s is found on a page only", (_to, rule, linkTo) => {
      const found = (where: "design" | "page") =>
        findIn(
          rule,
          placed(where, (home) => nodes(linkTo(home))),
        ).map(({ place }) => place);
      expect(found("page")).toEqual([{ kind: "element", on: "post", nodeId: "pic" }]);
      expect(found("design")).toEqual([]);
    });

    it("doesn't stop a publish, nor make its missing alt text a link's", () => {
      const site = (where: "design" | "page") =>
        placed(where, () => nodes({ kind: "page", pageId: "gone" }));
      expect(publishGate(site("page"), CATALOGUE)).toBe(publishGate(site("design"), CATALOGUE) + 1);
      const values = (where: "design" | "page") =>
        findIn(altTextRule, site(where)).map((finding) => finding.values?.linked);
      expect(values("page")).toEqual([1]);
      expect(values("design")).toEqual([undefined]);
    });
  });

  it("isn't what underlines its caption there", () => {
    const underlined = (where: "design" | "page") =>
      findIn(
        underlinedTextRule,
        placed(where, (home) => [
          testNode("Image", "pic", {
            image: { mediaId: "photo" },
            lookUnderline: true,
            link: { kind: "page", pageId: home },
          }),
        ]),
      );
    expect(underlined("page")).toEqual([]);
    expect(underlined("design")).toHaveLength(1);
  });

  it("counts for any other element's link there: a Button's is every post's", () => {
    const site = placed("design", () => [
      testNode("Button", "more", { label: "More", link: { kind: "page", pageId: "gone" } }),
    ]);
    expect(findIn(brokenLinksRule, site)).toHaveLength(1);
  });
});

describe("the Header's button (#3032)", () => {
  it.each(RULES)("linked to %s is found only while it's on", (_to, rule, linkTo) => {
    const found = (button?: boolean) => {
      const site = siteWith();
      const header = testNode("Header", "header", {
        buttonLabel: "Book a table",
        buttonLink: linkTo(site.homePageId),
        ...(button === undefined ? {} : { button }),
      });
      return findIn(rule, { ...site, layout: { ...site.layout, header: [header] } }).map(
        ({ place }) => place,
      );
    };
    expect(found(true)).toEqual([{ kind: "element", on: "header", nodeId: "header" }]);
    expect(found(false)).toEqual([]);
    // Never turned on: a new Header's is off.
    expect(found()).toEqual([]);
  });
});
