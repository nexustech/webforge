import { type PagePart, type PageWeight, pageId, type SiteDoc } from "@webforge/model";
import { testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { checkBuiltPages } from "../built-pages.js";
import { SITE_CHECK_RULES } from "../check.js";
import { DRAFT, withDraft } from "../test-site.test-helper.js";
import {
  BUILT_PAGE_RULES,
  FIRST_VIEW_LIMIT,
  FONTS_LIMIT,
  LATER_SHARE,
  PAGE_WEIGHT_LIMIT,
} from "./page-size.js";

const HTML: PagePart = { kind: "html", bytes: 5000 };
const LIGHT: PageWeight = {
  path: "index",
  title: "Home",
  total: 5000,
  later: 0,
  largest: HTML,
  firstView: { bytes: 5000, largest: HTML },
  fonts: [],
};
const photo = (mediaId: string, bytes = 400_000): PagePart => ({ kind: "picture", bytes, mediaId });

/** What `rule` finds in `site` built with pages of `weights`, each {@link LIGHT} but for what's given. */
function found(rule: string, site: SiteDoc, weights: readonly Partial<PageWeight>[]) {
  const report = checkBuiltPages({
    site,
    catalogue: CATALOGUE,
    weights: {
      pages: weights.map((weight) => ({ ...LIGHT, ...weight })),
      leftOut: { untrusted: false, other: false },
    },
  });
  const result = report.results.find((each) => each.rule === rule);
  if (result === undefined) throw new Error(`No rule ${rule}`);
  return result.findings;
}

const site = testSite([
  testNode("Image", "small", { image: { mediaId: "logo" } }),
  testNode("Image", "big", { image: { mediaId: "shop" } }),
]);
const home = site.homePageId;

describe("the rules of a finished build (SEO-13, #2286)", () => {
  it("are all tips, in a list the live check doesn't have", () => {
    expect(BUILT_PAGE_RULES.map(({ id, level }) => [id, level])).toEqual([
      ["pageWeight", "tip"],
      ["firstView", "tip"],
      ["fontsWeight", "tip"],
    ]);
    // The group is what its help is found by.
    const { results } = checkBuiltPages({
      site,
      catalogue: CATALOGUE,
      weights: { pages: [], leftOut: { untrusted: false, other: false } },
    });
    expect(results.map(({ group }) => group)).toEqual(["pageSize", "pageSize", "pageSize"]);
    const live = new Set(SITE_CHECK_RULES.map(({ id }) => id));
    expect(BUILT_PAGE_RULES.filter(({ id }) => live.has(id))).toEqual([]);
  });

  it("find nothing on a light page", () => {
    for (const { id } of BUILT_PAGE_RULES) expect(found(id, site, [{}]), id).toEqual([]);
  });

  it("say nothing of a page the site hasn't, as the Blog's own list, or of a draft", () => {
    const heavy = { total: PAGE_WEIGHT_LIMIT * 2 };
    expect(
      found("pageWeight", withDraft(site, []), [
        { ...heavy, path: "blog" },
        { ...heavy, path: "winter" },
      ]),
    ).toEqual([]);
    expect(DRAFT).toBe(pageId("winter"));
  });
});

describe("page weight", () => {
  it("is a tip over its limit, with the whole size and the heaviest picture's element", () => {
    const at = { total: PAGE_WEIGHT_LIMIT, largest: photo("shop") };
    expect(found("pageWeight", site, [at])).toEqual([]);
    expect(found("pageWeight", site, [{ ...at, total: PAGE_WEIGHT_LIMIT + 1 }])).toEqual([
      {
        key: home,
        place: { kind: "page", pageId: home },
        values: {
          pageBytes: PAGE_WEIGHT_LIMIT + 1,
          largest: "picture",
          largestBytes: 400_000,
          pictureOn: home,
          pictureId: "big",
        },
      },
    ]);
  });

  it("counts what's further down at a quarter", () => {
    const later = PAGE_WEIGHT_LIMIT / LATER_SHARE;
    expect(found("pageWeight", site, [{ total: later, later }])).toEqual([]);
    const [finding] = found("pageWeight", site, [{ total: later + 1, later }]);
    expect(finding?.values?.pageBytes).toBe(later + 1);
  });

  it("names no element for a heaviest part that isn't a picture, or one no element has", () => {
    for (const largest of [HTML, photo("gone")]) {
      const [finding] = found("pageWeight", site, [{ total: PAGE_WEIGHT_LIMIT * 2, largest }]);
      expect(finding?.values).not.toHaveProperty("pictureOn");
    }
  });

  it("finds a picture on its own page before the Header's, and in the Header when only there", () => {
    const withHeader = {
      ...site,
      layout: {
        ...site.layout,
        header: [
          testNode("Image", "top", { image: { mediaId: "shop" } }),
          testNode("Image", "only", { image: { mediaId: "crest" } }),
        ],
      },
    };
    const shownBy = (mediaId: string, from: SiteDoc = withHeader) =>
      found("pageWeight", from, [{ total: PAGE_WEIGHT_LIMIT * 2, largest: photo(mediaId) }])[0]
        ?.values?.pictureId;
    expect(shownBy("shop")).toBe("big");
    expect(shownBy("crest")).toBe("only");

    const page = withHeader.pages[home];
    if (page === undefined) throw new Error("no home page");
    const hidden = { ...page, settings: { ...page.settings, hideHeader: true } };
    expect(
      shownBy("crest", { ...withHeader, pages: { ...withHeader.pages, [home]: hidden } }),
    ).toBe(undefined);
  });
});

describe("first view", () => {
  it("is a tip over its limit, with its own size and heaviest part", () => {
    const view = (bytes: number) => ({
      total: 900_000,
      firstView: { bytes, largest: photo("logo") },
    });
    expect(found("firstView", site, [view(FIRST_VIEW_LIMIT)])).toEqual([]);
    expect(found("firstView", site, [view(FIRST_VIEW_LIMIT + 1)])).toEqual([
      expect.objectContaining({
        key: home,
        values: expect.objectContaining({ pageBytes: FIRST_VIEW_LIMIT + 1, pictureId: "small" }),
      }),
    ]);
  });
});

describe("fonts", () => {
  const withFonts = (heading: string, body: string, accent: string): SiteDoc => ({
    ...site,
    theme: {
      ...site.theme,
      fonts: {
        heading: { family: heading, fallback: "serif" },
        body: { family: body, fallback: "serif" },
        accent: { family: accent, fallback: "serif" },
      },
    },
  });
  const fonts = [
    { family: "Merriweather", bytes: FONTS_LIMIT - 1000 },
    { family: "Oswald", bytes: 1000 },
  ];

  it("are one finding over their limit, of the page with the most, at the heaviest font's field", () => {
    const from = withFonts("Oswald", "Merriweather", "Oswald");
    expect(found("fontsWeight", from, [{ fonts }])).toEqual([]);
    const more = [
      { family: "Merriweather", bytes: FONTS_LIMIT },
      fonts[1] ?? { family: "", bytes: 0 },
    ];
    expect(found("fontsWeight", from, [{ fonts }, { path: "404", fonts: more }])).toEqual([
      {
        key: "fonts",
        place: { kind: "theme", setting: "fonts.body" },
        values: { fontsBytes: FONTS_LIMIT + 1000, font: "Merriweather", fontBytes: FONTS_LIMIT },
      },
    ]);
  });

  it("are at the heading's or the accent's field when that's the heaviest", () => {
    const heavy = [{ fonts: [{ family: "Merriweather", bytes: FONTS_LIMIT + 1 }] }];
    const settingOf = (from: SiteDoc) => found("fontsWeight", from, heavy)[0]?.place;
    expect(settingOf(withFonts("Merriweather", "Inter", "Inter"))).toMatchObject({
      setting: "fonts.heading",
    });
    expect(settingOf(withFonts("Oswald", "Inter", "Merriweather"))).toMatchObject({
      setting: "fonts.accent",
    });
  });
});
