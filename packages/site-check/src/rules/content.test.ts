import { t } from "@webforge/i18n/components";
import {
  type MediaId,
  type MediaMeta,
  type NodeDoc,
  type PageId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { testComponent, testImage, testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE, catalogueWith } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { runRule } from "../check.js";
import { findIn } from "../test-site.test-helper.js";
import {
  altTextRule,
  brokenLinksRule,
  draftLinksRule,
  missingImagesRule,
  outdatedYearRule,
  pastAnnouncementRule,
  placeholdersRule,
  sampleDetailsRule,
  unpublishedLinksRule,
} from "./content.js";

const media = (...items: MediaMeta[]) => Object.fromEntries(items.map((item) => [item.id, item]));

describe("broken links", () => {
  it("lists a picture's link to a page that's gone, as a Button's (#1541)", () => {
    const site = testSite([
      testNode("Image", "pic", {
        image: { mediaId: "x" },
        link: { kind: "page", pageId: "page-gone" },
      }),
    ]);
    expect(findIn(brokenLinksRule, site)).toEqual([
      expect.objectContaining({ place: { kind: "element", on: site.homePageId, nodeId: "pic" } }),
    ]);
  });

  it("lists links to pages that are gone, by element or menu item, but not in hidden elements", () => {
    const gone = { kind: "page", pageId: "page-gone" };
    const site = testSite([
      testNode("Button", "shown", { label: "Menu", link: gone }),
      testNode("Button", "hidden", { label: "Old", link: gone, hidden: true }),
    ]);
    const withMenu = {
      ...site,
      menu: {
        follows: "custom" as const,
        items: [
          {
            id: "item" as never,
            hidden: false,
            kind: "page" as const,
            pageId: gone.pageId as never,
          },
        ],
      },
    };

    expect(findIn(brokenLinksRule, withMenu)).toEqual([
      { key: "menu/item/page-gone#", place: { kind: "menu", itemId: "item" } },
      {
        key: `${site.homePageId}/shown/page-gone#`,
        place: { kind: "element", on: site.homePageId, nodeId: "shown" },
      },
    ]);
  });

  it("counts links in a shared section only while a page holds a copy of it (F-ED-23)", () => {
    const gone = { kind: "page", pageId: "page-gone" };
    const shared = (copies: NodeDoc[]) => ({
      ...testSite(copies),
      sharedSections: {
        hours: {
          id: "hours" as SharedSectionId,
          name: "Hours",
          section: testNode("Section", "s", {
            content: [testNode("Button", "in", { link: gone })],
          }),
        },
      },
    });
    const copy = testNode(SHARED_COPY_TYPE, "c1", { sharedSectionId: "hours" });

    expect(findIn(brokenLinksRule, shared([]))).toEqual([]);
    expect(findIn(brokenLinksRule, shared([copy])).map((finding) => finding.place)).toEqual([
      { kind: "element", on: "hours", nodeId: "in" },
    ]);
    // Set to Don't publish, the copy isn't on the website, so neither is the link (#2872).
    const hidden = testNode(SHARED_COPY_TYPE, "c1", { sharedSectionId: "hours", hidden: true });
    expect(findIn(brokenLinksRule, shared([hidden]))).toEqual([]);
    // One copy shown is enough, whatever the others are.
    const shownToo = { ...copy, props: { ...copy.props, id: "c2" } };
    expect(findIn(brokenLinksRule, shared([hidden, shownToo]))).toHaveLength(1);
  });

  it("keys a missing document by its id, so each broken target is its own finding", () => {
    const site = testSite([
      testNode("Button", "doc", { label: "Menu", link: { kind: "file", mediaId: "media-gone" } }),
    ]);

    expect(findIn(brokenLinksRule, site).map((finding) => finding.key)).toEqual([
      `${site.homePageId}/doc/media-gone`,
    ]);
  });
});

/**
 * `site` with a page `id` holding `content`, a draft unless `draft` is false (G37, #864), and a
 * menu item for it.
 */
function withPage(site: SiteDoc, id: string, content: NodeDoc[], draft = true): SiteDoc {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const pageId = id as PageId;
  return {
    ...site,
    pages: {
      ...site.pages,
      [pageId]: {
        ...home,
        id: pageId,
        slug: id,
        title: "Winter menu",
        settings: { ...home.settings, ...(draft ? { draft } : {}) },
        doc: { root: { props: {} }, content },
      },
    },
    pageOrder: [...site.pageOrder, pageId],
    menu: {
      follows: "custom",
      items: [{ id: "item" as never, hidden: false, kind: "page", pageId }],
    },
  };
}

describe("links to draft pages (G37, #864)", () => {
  const toWinter = { kind: "page", pageId: "winter" };

  it("lists each published link to a draft page, with its name, but not the menu's item", () => {
    const site = withPage(
      testSite([
        testNode("Button", "shown", { label: "Winter", link: toWinter }),
        testNode("Button", "unpublished", { label: "Old", link: toWinter, hidden: true }),
        testNode("Button", "while", { label: "Soon", link: { ...toWinter, anchor: "soups" } }),
      ]),
      "winter",
      [],
    );

    expect(findIn(draftLinksRule, site)).toEqual([
      {
        key: `${site.homePageId}/shown/winter#`,
        place: { kind: "element", on: site.homePageId, nodeId: "shown" },
        values: { pageId: "winter", draftPage: "Winter menu" },
      },
      {
        key: `${site.homePageId}/while/winter#soups`,
        place: { kind: "element", on: site.homePageId, nodeId: "while" },
        values: { pageId: "winter", draftPage: "Winter menu" },
      },
    ]);
    // A link to a draft page isn't broken: the page is there. One to a section it lacks still is.
    expect(findIn(brokenLinksRule, site).map((finding) => finding.key)).toEqual([
      `${site.homePageId}/while/winter#soups`,
    ]);
  });

  it("finds none once the page is published, and none on the draft page itself", () => {
    const linking = [testNode("Button", "shown", { label: "Winter", link: toWinter })];

    expect(findIn(draftLinksRule, withPage(testSite(linking), "winter", [], false))).toEqual([]);
    // A draft linking to itself, or to another draft, isn't published either.
    expect(findIn(draftLinksRule, withPage(testSite(), "winter", linking))).toEqual([]);
  });

  it("checks nothing on a draft page: its broken links and placeholders wait for it", () => {
    const gone = { kind: "page", pageId: "page-gone" };
    const content = [testNode("Button", "dead", { label: "Gone", link: gone })];

    expect(findIn(brokenLinksRule, withPage(testSite(), "winter", content))).toEqual([]);
    expect(
      findIn(brokenLinksRule, withPage(testSite(), "winter", content, false)).map(
        (finding) => finding.key,
      ),
    ).toEqual(["winter/dead/page-gone#"]);
  });
});

describe("missing images and alt text", () => {
  const placed = (id: string, value: unknown) => testNode("Image", id, { image: value });

  it("finds images deleted from Media that a page still places", () => {
    const site = testSite(
      [placed("gone", { mediaId: "media-gone" }), placed("here", { mediaId: "photo" })],
      {
        media: media(testImage("photo")),
      },
    );

    expect(findIn(missingImagesRule, site)).toEqual([
      {
        key: `${site.homePageId}/gone/image`,
        place: { kind: "element", on: site.homePageId, nodeId: "gone" },
      },
    ]);
  });

  it("finds placements without alt text, the image's own or the placement's", () => {
    const site = testSite(
      [
        placed("none", { mediaId: "bare" }),
        placed("own", { mediaId: "bare", alt: "Our shop window" }),
        placed("inherited", { mediaId: "photo" }),
        placed("blanked", { mediaId: "photo", alt: " " }),
        placed("gone", { mediaId: "media-gone" }),
      ],
      { media: media(testImage("bare", { alt: "" }), testImage("photo")) },
    );

    expect(findIn(altTextRule, site)).toEqual([
      expect.objectContaining({
        key: `${site.homePageId}/none/image`,
        values: { image: "bare.jpg", mediaId: "bare" },
      }),
      expect.objectContaining({ key: `${site.homePageId}/blanked/image` }),
    ]);
  });

  it("says a linked picture without alt text is a link with no name (#1541)", () => {
    const site = testSite(
      [
        testNode("Image", "linked", {
          image: { mediaId: "bare" },
          link: { kind: "page", pageId: "about" },
        }),
        testNode("Image", "plain", { image: { mediaId: "bare" }, link: "" }),
      ],
      { media: media(testImage("bare", { alt: "" })) },
    );

    const [linked, plain] = findIn(altTextRule, site);
    expect(linked?.values).toEqual({ image: "bare.jpg", mediaId: "bare", linked: 1 });
    expect(plain?.values).toEqual({ image: "bare.jpg", mediaId: "bare" });
  });

  it("never says so of a picture in one of the site's own components, whose link can be another's (#2163)", () => {
    const own = testComponent("pricecard0000000", {
      fields: { image: { kind: "media", label: "Photo" }, link: { kind: "link", label: "More" } },
      defaults: {},
    });
    const site = testSite(
      [
        testNode(own.type, "own", {
          image: { mediaId: "bare" },
          link: { kind: "page", pageId: "about" },
        }),
      ],
      { media: media(testImage("bare", { alt: "" })) },
    );

    const found = findIn(altTextRule, site, { catalogue: catalogueWith([own]) });
    expect(found.map(({ values }) => values)).toEqual([{ image: "bare.jpg", mediaId: "bare" }]);
  });

  it("asks no alt text of a picture its layout doesn't show: a Text only Hero's (#670)", () => {
    const site = testSite(
      [
        testNode("Hero", "textOnly", { variant: "minimal", image: { mediaId: "bare" } }),
        testNode("Hero", "split", { variant: "split", image: { mediaId: "bare" } }),
      ],
      { media: media(testImage("bare", { alt: "" })) },
    );

    expect(findIn(altTextRule, site)).toEqual([
      expect.objectContaining({ key: `${site.homePageId}/split/image` }),
    ]);
  });

  it("asks no alt text of a section's background image, which is decorative (2.26)", () => {
    const site = testSite(
      [testNode("Section", "s", { backgroundImage: { mediaId: "bare" }, content: [] })],
      { media: media(testImage("bare", { alt: "" })) },
    );

    expect(findIn(altTextRule, site)).toEqual([]);
    // Deleted from Media, it's still a gap.
    expect(findIn(missingImagesRule, { ...site, media: {} })).toHaveLength(1);
  });

  it("checks images in a list's items too", () => {
    const site = testSite([
      testNode("Testimonial", "quote", { photo: { mediaId: "bare" as MediaId } }),
    ]);

    expect(findIn(missingImagesRule, site).map((finding) => finding.key)).toEqual([
      `${site.homePageId}/quote/photo`,
    ]);
  });
});

describe("placeholders", () => {
  const keys = (nodes: Parameters<typeof testSite>[0]) => {
    const site = testSite(nodes);
    return findIn(placeholdersRule, site).map((finding) =>
      finding.key.slice(site.homePageId.length + 1),
    );
  };

  it("finds the starter texts that tell the owner what to write", () => {
    expect(
      keys([
        testNode("Text", "starter", { text: `<p>${t("starter.text")}</p>` }),
        testNode("Text", "blank", { text: "<p>Tell visitors your story: how you started.</p>" }),
        testNode("Heading", "fine", { text: "Fresh bread daily" }),
        testNode("Button", "label", { label: t("starter.buttonLabel") }),
      ]),
    ).toEqual(["starter/text", "blank/text"]);
  });

  it("finds a Quote's starter words and name, each until it's changed (#1533)", () => {
    const quote = `<p>${t("starter.quoteText")}</p>`;
    const name = t("starter.quoteName");
    expect(
      keys([
        testNode("Quote", "new", { quote, name, source: "" }),
        testNode("Quote", "words", { quote: "<p>Best bread in Leeds.</p>", name }),
        testNode("Quote", "done", { quote: "<p>Best bread in Leeds.</p>", name: "Sam" }),
      ]),
    ).toEqual(["new/quote", "new/name", "words/name"]);
  });

  it("finds each of a Scrolling text's starter phrases, until it's changed (#1573)", () => {
    const phrases = ["starter.phraseOne", "starter.phraseTwo", "starter.phraseThree"] as const;
    const written = phrases.map((key, index) => ({ id: `p${index}`, text: t(key) }));
    const left = (items: readonly object[]) =>
      keys([testNode("ScrollingText", "band", { phrases: items })]);
    expect(left(written)).toHaveLength(3);
    for (const only of written) {
      const others = written.map((each) => (each === only ? each : { ...each, text: "Open late" }));
      expect(left(others)).toHaveLength(1);
    }
    expect(left([{ id: "p0", text: "Fresh every morning" }])).toEqual([]);
  });

  it("finds a starter plan's sentence, and each line of its list while the others are changed (#1589)", () => {
    const list = (...lines: string[]) =>
      `<ul>${lines.map((line) => `<li><p>${line}</p></li>`).join("")}</ul>`;
    const plan = (id: string, details: string) => testNode("PricingPlan", id, { details });
    expect(
      keys([
        plan("sentence", `<p>${t("starter.planDetails")}</p>`),
        plan("one", list(t("starter.planLineOne"), "Hedges")),
        plan("two", list("Mowing", t("starter.planLineTwo"), "Hedges")),
        plan("three", list("Mowing", t("starter.planLineThree"))),
        plan("written", list("Mowing", "Hedges")),
        // A line in someone's own words, though a team member's starter role is the same.
        plan("own", `<h3>${t("starter.teamMemberRole")}</h3>${list(t("starter.teamMemberRole"))}`),
      ]),
    ).toEqual(["sentence/details", "one/details", "two/details", "three/details"]);
  });

  /** The starter texts in ordinary words, each with the one field it starts in. */
  const ORDINARY = [
    ["starter.teamMemberName", "TeamMember", "name"],
    ["starter.teamMemberRole", "TeamMember", "role"],
    ["starter.testimonialName", "Testimonial", "name"],
    ["starter.testimonialRole", "Testimonial", "role"],
    ["starter.quoteName", "Quote", "name"],
    ["starter.listItem", "ListItem", "text"],
  ] as const;

  it.each(ORDINARY)(
    "finds %s only where it's still its field's own starter text (#3101)",
    (key, type, field) => {
      const text = t(key);
      // In every text field there is, of every kind of section and element.
      const found: string[] = [];
      let asked = 0;
      for (const [each, component] of Object.entries(CATALOGUE)) {
        for (const [name, { kind }] of Object.entries(component.fields)) {
          if (kind !== "text" && kind !== "richtext") continue;
          asked += 1;
          const value = kind === "richtext" ? `<p>${text}</p>` : text;
          if (keys([testNode(each, "one", { [name]: value })]).includes(`one/${name}`)) {
            found.push(`${each}.${name}`);
          }
        }
      }
      expect(asked).toBeGreaterThan(50);
      expect(found).toEqual([`${type}.${field}`]);
    },
  );

  it("finds a starter text that is an instruction wherever it is (#3101)", () => {
    for (const key of [
      "starter.slideText",
      "starter.testimonialQuote",
      "legalPage.note",
    ] as const) {
      expect(keys([testNode("FormField", "field", { label: t(key) })])).toEqual(["field/label"]);
    }
  });

  it("takes a form field labelled Your name for a label, not a placeholder (#3101)", () => {
    expect(keys([testNode("FormField", "field", { label: "Your name" })])).toEqual([]);
  });

  describe("in one of the site's own components (#3133)", () => {
    const own = (title: string) =>
      testComponent("lunchmenu0000000", {
        label: "Lunch menu",
        place: "section",
        fields: {
          title: { kind: "text", label: "Title" },
          text: { kind: "richtext", label: "Words" },
          link: { kind: "link", label: "Link" },
        },
        defaults: { title },
      });
    const found = (title: string, props: Readonly<Record<string, unknown>> = {}) => {
      const component = own(title);
      const site = testSite([testNode(component.type, "menu", { title, ...props })]);
      return findIn(placeholdersRule, site, { catalogue: catalogueWith([component]) }).map(
        ({ key }) => key.slice(`${site.homePageId}/menu/`.length),
      );
    };

    it("takes its name for a good title", () => {
      expect(found("Lunch menu")).toEqual([]);
    });

    it("finds a text that only repeats its field's label", () => {
      expect(found("Title")).toEqual(["title"]);
    });

    it("takes its starting words as written for the site, ordinary ones too", () => {
      expect(found("Your name")).toEqual([]);
    });

    it("finds dummy Latin, an instruction and an example link as anywhere", () => {
      expect(found("Lorem ipsum dolor")).toEqual(["title"]);
      expect(found("Add your opening hours")).toEqual(["title"]);
      expect(found("Soup", { link: { kind: "url", href: "https://example.com" } })).toEqual([
        "link",
      ]);
    });
  });

  it("finds a default that only names its element, dummy Latin and example links", () => {
    expect(
      keys([
        testNode("Heading", "heading", { text: "Heading" }),
        testNode("Text", "latin", { text: "<p>Lorem ipsum dolor sit amet.</p>" }),
        testNode("Text", "linked", {
          text: '<p>See <a href="https://example.com/menu">menu</a></p>',
        }),
        testNode("Button", "url", {
          label: "Menu",
          link: { kind: "url", href: "https://www.example.org" },
        }),
        testNode("Button", "mail", {
          label: "Mail",
          link: { kind: "email", address: "me@example.net" },
        }),
        testNode("Button", "real", {
          label: "Mail",
          link: { kind: "email", address: "me@rosas.co.uk" },
        }),
        testNode("Text", "lookalike", { text: '<p><a href="https://myexample.com">Ours</a></p>' }),
      ]),
    ).toEqual(["heading/text", "latin/text", "linked/text", "url/link", "mail/link"]);
  });

  it("finds them in elements in slots: a List's starter items", () => {
    expect(
      keys([
        testNode("Section", "section", {
          content: [testNode("ListItem", "item", { text: t("starter.listItem") })],
        }),
      ]),
    ).toEqual(["item/text"]);
  });

  it("reads a Table row's cells only for its Table's columns, as the export draws them (6.16c)", () => {
    const table = (columns: string) =>
      testNode("Table", "prices", {
        columns,
        rows: [testNode("TableRow", "row", { cell1: "Bread", cell2: "£3", cell3: "Lorem ipsum" })],
      });

    expect(keys([table("2")])).toEqual([]);
    expect(keys([table("3")])).toEqual(["row/cell3"]);
  });

  it("finds them in a list field's items: a form field's choices", () => {
    expect(
      keys([
        testNode("FormField", "choice", {
          options: [
            { id: "a", label: "Bread" },
            { id: "b", label: "Lorem ipsum" },
          ],
        }),
      ]),
    ).toEqual(["choice/options.1.label"]);
  });
});

describe("outdated year (F-CM-8)", () => {
  const site = testSite([
    testNode("Text", "hidden", { text: "<p>© {year} Rosa's</p>", hidden: true }),
    testNode("Heading", "title", { text: "Rosa's Bakery" }),
    testNode("Text", "copyright", { text: "<p>© {YEAR} Rosa's Bakery</p>" }),
    testNode("Text", "again", { text: "<p>Since 1990, still baking in {year}</p>" }),
  ]);
  const year = (published?: { year: number; thisYear: number }) =>
    outdatedYearRule.check({
      site,
      catalogue: CATALOGUE,
      ...(published === undefined ? {} : { published }),
    });

  it("tips once, at the first exported text with {year}, when the site was published in an earlier year", () => {
    expect(year({ year: 2026, thisYear: 2027 })).toEqual([
      {
        key: "2026/2027",
        place: { kind: "element", on: site.homePageId, nodeId: "copyright" },
        values: { publishedYear: 2026 },
      },
    ]);
  });

  it("tips at the text of one of the site's own components too, which the export fills in (#3137)", () => {
    const own = testComponent("pricecard0000000");
    const its = testSite([testNode(own.type, "card", { text: "© {year} Rosa's" })]);
    its.components[own.id] = own;
    const found = outdatedYearRule.check({
      site: its,
      catalogue: catalogueWith([own], () => () => ({ html: "<p>© {year}</p>" })),
      published: { year: 2026, thisYear: 2027 },
    });
    expect(found).toMatchObject([{ place: { nodeId: "card" } }]);
  });

  it("says nothing when the site was published this year, or hasn't been", () => {
    expect(year({ year: 2027, thisYear: 2027 })).toEqual([]);
    expect(year()).toEqual([]);
  });

  it("tips at a page whose title or description has {year}, when no element's text does", () => {
    const plain = testSite([testNode("Text", "copyright", { text: "<p>© Rosa's</p>" })]);
    const home = plain.pages[plain.homePageId];
    if (home === undefined) throw new Error("no home page");
    const offers = {
      ...plain,
      pages: {
        ...plain.pages,
        [home.id]: { ...home, settings: { ...home.settings, description: "Our {year} cakes" } },
      },
    };
    expect(
      outdatedYearRule.check({
        site: offers,
        catalogue: CATALOGUE,
        published: { year: 2026, thisYear: 2027 },
      }),
    ).toEqual([expect.objectContaining({ place: { kind: "page", pageId: plain.homePageId } })]);
  });

  it("tips at Custom Code with {year} outside its scripts and styles, as the export fills it in", () => {
    const check = (code: string, settings?: { head?: string; bodyEnd?: string }) => {
      const custom = testSite([testNode("CustomCode", "widget", { code })]);
      return outdatedYearRule.check({
        site:
          settings === undefined ? custom : { ...custom, code: { ...custom.code, ...settings } },
        catalogue: CATALOGUE,
        published: { year: 2026, thisYear: 2027 },
      });
    };
    const inScript = "<script>const year = `{year}`;</script><style>/* {year} */</style>";

    expect(check("<p>© {year} Rosa's</p>")).toEqual([
      expect.objectContaining({
        place: { kind: "element", on: expect.any(String), nodeId: "widget" },
      }),
    ]);
    // A script's or a style's {year} stays as written: nothing to say.
    expect(check(inScript)).toEqual([]);
    // Settings' Custom Code goes into every page: its HTML, but not its scripts.
    expect(check(inScript, { bodyEnd: "<footer>© {year}</footer>" })).toEqual([
      expect.objectContaining({ place: { kind: "code", part: "bodyEnd" } }),
    ]);
    expect(check(inScript, { head: inScript })).toEqual([]);
  });

  it("says nothing when no text has {year}", () => {
    expect(
      outdatedYearRule.check({
        site: testSite([testNode("Text", "copyright", { text: "<p>© 2026 Rosa's</p>" })]),
        catalogue: CATALOGUE,
        published: { year: 2026, thisYear: 2027 },
      }),
    ).toEqual([]);
  });
});

describe("an Announcement bar past its last day (6.4)", () => {
  const bar = (id: string, lastDay: string, props: Record<string, unknown> = {}) =>
    testNode("AnnouncementBar", id, { text: "Closed 24–26 December", lastDay, ...props });
  const site = testSite([
    bar("on-the-page", "2026-12-20"),
    bar("hidden", "2026-12-01", { hidden: true }),
  ]);
  const withBars = {
    ...site,
    layout: { ...site.layout, header: [bar("every-page", "2026-12-26"), ...site.layout.header] },
  };
  const past = (today?: string) =>
    pastAnnouncementRule.check({
      site: withBars,
      catalogue: CATALOGUE,
      ...(today === undefined ? {} : { today }),
    });

  it("tips at each shown bar whose last day was before today, keyed by its last day", () => {
    expect(past("2026-12-27")).toEqual([
      {
        key: "header/every-page/2026-12-26",
        place: { kind: "element", on: "header", nodeId: "every-page" },
      },
      {
        key: `${site.homePageId}/on-the-page/2026-12-20`,
        place: { kind: "element", on: site.homePageId, nodeId: "on-the-page" },
      },
    ]);
  });

  it("says nothing on its last day, for a bar with none, or without today", () => {
    expect(past("2026-12-20")).toEqual([]);
    expect(past()).toEqual([]);
    expect(
      pastAnnouncementRule.check({
        site: testSite([bar("no-day", "")]),
        catalogue: CATALOGUE,
        today: "2027-01-01",
      }),
    ).toEqual([]);
  });

  it("tips at a bar hidden only while editing, which is published, but not on a draft page", () => {
    const editing = testSite([bar("editing", "2026-12-20", { editorHidden: true })]);
    const drafted = withPage(testSite(), "winter", [bar("draft", "2026-12-20")]);
    const tips = (on: SiteDoc) =>
      runRule(pastAnnouncementRule, { site: on, catalogue: CATALOGUE, today: "2027-01-01" });

    expect(tips(editing)).toEqual([
      expect.objectContaining({ key: expect.stringContaining("/editing/") }),
    ]);
    expect(tips(drafted)).toEqual([]);
  });

  it("has its texts", () => {
    expect(t("siteCheck.rule.pastAnnouncement.fail.one")).toContain("Delete it");
  });
});

describe("sample contact details (#1254)", () => {
  it("finds a made-up email address or phone number in Site Settings, text and phone links", () => {
    const site = testSite([
      testNode("Text", "visit", {
        text: "<p>Call +44 1632 960 123 or write to hello@example.com</p>",
      }),
      testNode("Text", "real", { text: "<p>Call 020 7123 4567 or write to rosa@rosas.co.uk</p>" }),
      testNode("Button", "call", {
        label: "Call us",
        link: { kind: "phone", number: "+44 1632 960 123" },
      }),
      testNode("Button", "callReal", {
        label: "Call us",
        link: { kind: "phone", number: "+44 20 7123 4567" },
      }),
      // An example email link is the placeholder rule's, not this one's too.
      testNode("Button", "mail", {
        label: "Mail",
        link: { kind: "email", address: "hello@example.com" },
      }),
    ]);
    const withContact: SiteDoc = {
      ...site,
      settings: {
        ...site.settings,
        contact: {
          ...site.settings.contact,
          email: "hello@example.com",
          phone: "+44 20 7946 0000",
        },
      },
    };

    expect(
      findIn(sampleDetailsRule, withContact).map((finding) =>
        finding.key.replace(`${site.homePageId}/`, ""),
      ),
    ).toEqual(["contact.email", "contact.phone", "visit/text", "call/link"]);
    // Each names what's made up, so its row says why it's there (#3062): a button shows no number.
    expect(findIn(sampleDetailsRule, withContact).map(({ values }) => values?.example)).toEqual([
      "hello@example.com",
      "+44 20 7946 0000",
      "hello@example.com",
      "+44 1632 960 123",
    ]);
    expect(findIn(sampleDetailsRule, withContact)[0]?.place).toEqual({
      kind: "contact",
      field: "email",
    });
  });

  it("names a sample phone beside an example mail link, which stays Placeholder text's", () => {
    const linked = (phone: string) =>
      `<p>Call ${phone} or <a href="mailto:hello@example.com">hello@example.com</a></p>`;
    const site = testSite([
      testNode("Text", "both", { text: linked("+44 1632 960 123") }),
      testNode("Text", "mailOnly", { text: linked("020 7555 0123") }),
    ]);
    expect(
      findIn(sampleDetailsRule, site).map((finding) =>
        finding.key.replace(`${site.homePageId}/`, ""),
      ),
    ).toEqual(["both/text"]);
  });

  it("names a price in words as the site's language reads it (#3117)", () => {
    const site = testSite([
      testNode("Text", "groom", {
        text: "<p>A full groom is forty-five pounds</p>",
        examples: { text: true },
      }),
    ]);
    const example = () => findIn(sampleDetailsRule, site)[0]?.values?.example;
    site.settings.general.language = "en-GB";
    expect(example()).toBe("forty-five pounds");
    // A weight, on an American site.
    site.settings.general.language = "en-US";
    expect(example()).toBeUndefined();
  });

  it("finds each element with a text marked as an example once, naming its first detail (#1228)", () => {
    const site = testSite([
      testNode("Text", "hours", {
        text: "<p>Open Mon–Fri, 9am to 5pm</p>",
        examples: { text: true },
      }),
      // A sample testimonial: marked on each text, found once, named by its role's detail.
      testNode("Testimonial", "review", {
        quote: "The best bread in town",
        name: "Margaret",
        role: "In every Saturday",
        examples: { quote: true, name: true, role: true },
      }),
      // Marked and a placeholder too: found once, here, and not as a placeholder.
      testNode("Text", "both", {
        text: "<p>Add your opening hours here</p>",
        examples: { text: true },
      }),
      testNode("Text", "own", { text: "<p>Open Mon–Fri, 9am to 5pm</p>" }),
    ]);
    const found = findIn(sampleDetailsRule, site).map((finding) => ({
      key: finding.key.replace(`${site.homePageId}/`, ""),
      values: finding.values,
    }));
    expect(found).toEqual([
      { key: "hours/text", values: { exampleText: "Open Mon–Fri, 9am to 5pm", example: "9am" } },
      // Known by its name, though its quote was marked first (#1449).
      { key: "review/quote", values: { exampleText: "Margaret", example: "Saturday" } },
      { key: "both/text", values: { exampleText: "Add your opening hours here" } },
    ]);
    expect(
      findIn(placeholdersRule, site).map((finding) =>
        finding.key.replace(`${site.homePageId}/`, ""),
      ),
    ).not.toContain("both/text");
  });

  it("finds a rating marked as an example by itself only once its element's texts are dealt with (#1532)", () => {
    const review = (examples: Readonly<Record<string, true>>, rating = "5") =>
      testNode("Testimonial", "review", { quote: "Lovely.", name: "Margaret", rating, examples });
    const marked = { quote: true, name: true, rating: true } as const;
    const values = (...nodes: NodeDoc[]) =>
      findIn(sampleDetailsRule, testSite(nodes)).map((finding) => finding.values);

    expect(values(review(marked))).toEqual([{ exampleText: "Margaret" }]);
    expect(values(review({ rating: true }))).toEqual([{ exampleRating: "5" }]);
    // The person's own, or taken off: nothing to check.
    expect(values(review({}))).toEqual([]);
    expect(values(review({ rating: true }, "none"))).toEqual([]);
    // A section's comes before its other texts, and is still one row with them.
    const section = (examples: Readonly<Record<string, true>>) =>
      testNode("Testimonials", "said", {
        title: "Kind words",
        overallRating: "4.9",
        ratingLine: "from 120 reviews",
        items: [],
        examples,
      });
    expect(values(section({ overallRating: true }))).toEqual([{ exampleRating: "4.9" }]);
    expect(values(section({ overallRating: true, ratingLine: true }))).toHaveLength(1);
    // Its text alone, once the person has picked a rating of their own.
    expect(values(section({ ratingLine: true }))).toEqual([{ exampleText: "from 120 reviews" }]);
  });

  it("looks at no other choice: only what a component says is a rating (#1532)", () => {
    for (const [type, component] of Object.entries(CATALOGUE)) {
      for (const [name, field] of Object.entries(component.fields)) {
        if (field.kind !== "select" || component.ratings?.includes(name) === true) continue;
        const props = { [name]: "5", examples: { [name]: true } };
        const site = testSite([testNode(type, "it", props)]);
        const rows = findIn(sampleDetailsRule, site).map((finding) => finding.values);
        expect(
          rows.filter((row) => row !== undefined && "exampleRating" in row),
          name,
        ).toEqual([]);
      }
    }
  });

  it("tells marked elements apart by their text, each found once with or without a detail (#1449)", () => {
    const testimonial = (id: string, name: string, role: string) =>
      testNode("Testimonial", id, {
        quote: "Lovely spot to work for an hour, and the coffee is always good and hot.",
        name,
        role,
        examples: { quote: true, name: true, role: true },
      });
    const site = testSite([
      testimonial("margaret", "Margaret", "Comes in every Saturday"),
      testimonial("owen", "Owen", "Walks the river path"),
      testimonial("aisha", "Aisha", "Works from the window seat"),
      // No name or title: its first marked text, cut to 40 characters as a reader counts them
      // (`shortened`, shared with the plan's titles).
      testNode("Text", "story", {
        text: "<p>We have baked bread on this corner since the day we opened our doors.</p>",
        examples: { text: true },
      }),
      // Marked but empty: nothing to check, so no row.
      testNode("Text", "empty", { text: "<p></p>", examples: { text: true } }),
    ]);

    expect(findIn(sampleDetailsRule, site).map((finding) => finding.values)).toEqual([
      { exampleText: "Margaret", example: "Saturday" },
      { exampleText: "Owen" },
      { exampleText: "Aisha" },
      { exampleText: "We have baked bread on this corner sinc…" },
    ]);
  });

  it("leaves a field bound to Site Settings to Site Settings' own finding", () => {
    const site = testSite([
      testNode("Footer", "footer", {
        text: "+44 1632 960 123",
        bindings: { text: "contact.phone" },
      }),
    ]);
    expect(findIn(sampleDetailsRule, site)).toEqual([]);
    // The same text, not bound, is the element's own.
    const own = testSite([testNode("Footer", "footer", { text: "+44 1632 960 123" })]);
    expect(findIn(sampleDetailsRule, own)).toHaveLength(1);
  });
});

describe("links to sections that aren't published (#2872)", () => {
  const toSoups = { kind: "page", pageId: "winter", anchor: "soups" };
  const linking = [testNode("Button", "link", { label: "Soups", link: toSoups })];
  const soups = (more: object = { hidden: true }) => [
    testNode("Section", "soups", { advanced: { anchorId: "soups" }, content: [], ...more }),
  ];

  it("lists the link, with the page and the section it goes to, until that's published", () => {
    const site = withPage(testSite(linking), "winter", soups(), false);

    expect(findIn(unpublishedLinksRule, site)).toEqual([
      {
        key: `${site.homePageId}/link/link#0/winter#soups`,
        place: { kind: "element", on: site.homePageId, nodeId: "link" },
        values: { pageId: "winter", hiddenOn: "winter", hiddenId: "soups" },
      },
    ]);
    expect(findIn(brokenLinksRule, site)).toEqual([]);
    expect(
      findIn(unpublishedLinksRule, withPage(testSite(linking), "winter", soups({}), false)),
    ).toEqual([]);
  });

  it("leaves a link to a draft page to that rule, and a draft page's own links out", () => {
    const toDraft = withPage(testSite(linking), "winter", soups());
    expect(findIn(unpublishedLinksRule, toDraft)).toEqual([]);
    expect(findIn(draftLinksRule, toDraft)).toHaveLength(1);
    expect(
      findIn(unpublishedLinksRule, withPage(testSite(), "winter", [...linking, ...soups()])),
    ).toEqual([]);
  });

  it("lists a link visitors see to a shared section whose every copy is set so, once", () => {
    const hours = "hours" as SharedSectionId;
    const section = testNode("Section", "s", { advanced: { anchorId: "times" }, content: [] });
    const copy = (id: string, more: object = {}) =>
      testNode(SHARED_COPY_TYPE, id, { sharedSectionId: hours, hidden: true, ...more });
    const site = testSite([copy("c1"), copy("c2", { anchorSuffix: "2" })], {
      sharedSections: { [hours]: { id: hours, name: "Hours", section } },
    });
    const link = { kind: "page", pageId: site.homePageId, anchor: "times" };
    site.pages[site.homePageId]?.doc.content.push(testNode("Button", "to", { label: "Go", link }));

    expect(findIn(unpublishedLinksRule, site)).toEqual([
      expect.objectContaining({
        place: { kind: "element", on: site.homePageId, nodeId: "to" },
        values: { pageId: site.homePageId, hiddenOn: site.homePageId, hiddenId: "c1" },
      }),
    ]);
    expect(findIn(brokenLinksRule, site)).toEqual([]);
  });

  it("lists a menu item's too", () => {
    const site = withPage(testSite(), "winter", soups(), false);
    const items = [
      { id: "m" as never, hidden: false, kind: "section" as const, label: "Soups", link: toSoups },
    ];

    expect(
      findIn(unpublishedLinksRule, { ...site, menu: { follows: "custom", items: items as never } }),
    ).toEqual([expect.objectContaining({ place: { kind: "menu", itemId: "m" } })]);
  });
});
