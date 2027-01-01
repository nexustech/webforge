import { simpleModeCodes } from "@webforge/editor-ui/simple-mode";
import type { MediaId, PageId, SharedSectionId, SiteDoc } from "@webforge/model";
import { teamComponent, testComponent, testNode } from "@webforge/model/testing";
import { checkSite, type Finding } from "@webforge/site-check";
import { siteLibrary, withStoredComponents } from "@webforge/site-components";
import { catalogueWith } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { describeDetail, describePlace } from "./describe.js";

/** The starter site, with a menu item to a page and one in a dropdown. */
function site(): SiteDoc {
  const base = starterSite({ name: "Rosa's" });
  return {
    ...base,
    layout: {
      header: [{ type: "Heading", props: { id: "logo", text: "Rosa's", layerName: "Logo" } }],
      footer: [{ type: "Text", props: { id: "small", text: "<p>Thanks</p>" } }],
    },
    menu: {
      follows: "custom",
      items: [
        { id: "home" as never, hidden: false, kind: "page", pageId: base.homePageId },
        {
          id: "more" as never,
          hidden: false,
          kind: "group",
          label: "More",
          children: [
            {
              id: "prices" as never,
              hidden: false,
              kind: "link",
              label: "Prices",
              link: { kind: "url", href: "https://rosas.co.uk" },
            },
          ],
        },
      ],
    } as SiteDoc["menu"],
  };
}

const at = (place: Finding["place"], values?: Finding["values"]): Finding => ({
  key: "k",
  place,
  ...(values === undefined ? {} : { values }),
});

describe("describePlace", () => {
  it("names the theme's fonts, whichever is heaviest (#2286)", () => {
    const place = { kind: "theme", setting: "fonts.body" } as const;
    expect(describePlace({ key: "fonts", place }, starterSite(), siteLibrary)).toBe(
      "Theme › Fonts",
    );
  });

  const doc = site();
  const name = (finding: Finding) => describePlace(finding, doc, siteLibrary);

  it("names elements by their given name or kind, and where they are", () => {
    expect(name(at({ kind: "element", on: "header", nodeId: "logo" }))).toBe("Logo in the Header");
    expect(name(at({ kind: "element", on: "footer", nodeId: "small" }))).toBe("Text in the Footer");
  });

  it("names an element after a form whose choice field has options (#2199)", () => {
    // An option is a list item, not an element: the search used to read its `props` and throw.
    const withForm: SiteDoc = {
      ...doc,
      layout: {
        ...doc.layout,
        footer: [
          {
            type: "Form",
            props: {
              id: "form",
              fields: [
                {
                  type: "FormField",
                  props: { id: "size", kind: "choice", options: [{ label: "Small" }] },
                },
              ],
            },
          },
          { type: "Text", props: { id: "after", text: "<p>Thanks</p>" } },
        ],
      },
    };
    const place = at({ kind: "element", on: "footer", nodeId: "after" });
    expect(describePlace(place, withForm, siteLibrary)).toBe("Text in the Footer");
  });

  it("tells an example to check apart by its text, unless it has a name given in Layers (#1449)", () => {
    const footer = { kind: "element", on: "footer", nodeId: "small" } as const;
    expect(name(at(footer, { exampleText: "Margaret" }))).toBe("Text “Margaret” in the Footer");
    // A name the person gave wins: never both.
    const logo = { kind: "element", on: "header", nodeId: "logo" } as const;
    expect(name(at(logo, { exampleText: "Rosa's" }))).toBe("Logo in the Header");
  });

  it("never names an element or a shared section by its id, when it can't find it (#1170)", () => {
    expect(name(at({ kind: "element", on: doc.homePageId, nodeId: "LD5wURuiGOJhw1YE" }))).toBe(
      "An element on “Rosa's”",
    );
    // A Puck id says what the element is.
    const question = "FaqItem-17778910-5602-4ae7-8159-ca92d1990903";
    expect(name(at({ kind: "element", on: doc.homePageId, nodeId: question }))).toBe(
      "Question on “Rosa's”",
    );
    expect(name(at({ kind: "element", on: "Nope-1234" as SharedSectionId, nodeId: "gone" }))).toBe(
      "An element in a shared section",
    );
  });

  it("names a shared section by its name, and one without a name by what it is (#1170)", () => {
    const section = (id: string, name: string) => ({
      id: id as never,
      name,
      section: {
        type: "Section",
        props: { id: `${id}-section`, children: [{ type: "Heading", props: { id: `${id}-h` } }] },
      },
    });
    const shared = {
      ...doc,
      sharedSections: { offers: section("offers", "Offers"), blank: section("blank", " ") },
    };
    const named = (on: string, nodeId: string) =>
      describePlace(at({ kind: "element", on: on as never, nodeId }), shared, siteLibrary);
    expect(named("offers", "offers-h")).toBe("Heading in the shared section “Offers”");
    expect(named("blank", "blank-h")).toBe("Heading in a shared section");
  });

  it("names menu items by their label or their page's title, in dropdowns too", () => {
    expect(name(at({ kind: "menu", itemId: "home" }))).toBe("Menu item “Rosa's”");
    expect(name(at({ kind: "menu", itemId: "prices" }))).toBe("Menu item “Prices”");
  });

  it("names pages, untitled ones by file, Media by file name, the theme by its colours", () => {
    const untitled = {
      ...doc,
      pages: {
        ...doc.pages,
        [doc.homePageId]: { ...(doc.pages[doc.homePageId] as SiteDoc["pages"][PageId]), title: "" },
      },
    };
    expect(describePlace(at({ kind: "page", pageId: doc.homePageId }), untitled, siteLibrary)).toBe(
      "Untitled page (index.html)",
    );
    // In quotes, by its file alone: never "on “Untitled page (index.html)”" (#1941).
    expect(
      describePlace(
        at({ kind: "element", on: doc.homePageId, nodeId: "LD5wURuiGOJhw1YE" }),
        untitled,
        siteLibrary,
      ),
    ).toBe("An element on “index.html”");
    expect(name(at({ kind: "media", mediaId: "m" as MediaId }, { name: "menu.pdf" }))).toBe(
      "menu.pdf",
    );
    expect(
      name(
        at(
          { kind: "theme", setting: "colors.primary" },
          { palette: "inverse", foreground: "primary", background: "base-100" },
        ),
      ),
    ).toBe("Brand on Surface, in reversed sections");
    // In the Theme tab's words (#1174).
    expect(
      name(
        at(
          { kind: "theme", setting: "colors.primary" },
          { palette: "colors", foreground: "primary", background: "base-300" },
        ),
      ),
    ).toBe("Brand is hard to read on Third surface");
    expect(name(at({ kind: "address" }))).toBe("Site Settings › Web address");
    expect(name(at({ kind: "code", part: "css" }))).toBe("Custom Code › Stylesheet");
    // Being found (3.17).
    expect(name(at({ kind: "contact", field: "openingHours" }))).toBe(
      "Site Settings › Opening hours",
    );
    expect(name(at({ kind: "search" }))).toBe("Site Settings › Search engines");
    expect(name(at({ kind: "guide", guide: "searchConsole" }))).toBe("Open Google Search Console");
  });
});

/** What the panel says of `finding` in Advanced mode, and in Simple mode (#1738). */
const inAdvanced = (finding: Finding) => describeDetail(finding, site(), siteLibrary, true);
const inSimple = (finding: Finding) => describeDetail(finding, site(), siteLibrary, false);

describe("describeDetail", () => {
  it("says why the section a link goes to is left out of the website, and what to do (#2791)", () => {
    const own = testComponent("pricecard0000000", { label: "Price card" });
    const library = withStoredComponents(siteLibrary, [own]);
    const goingTo = (type: string) => {
      const doc = site();
      doc.layout.footer = [testNode(type, "target")];
      const finding: Finding = {
        key: "k",
        place: { kind: "menu", itemId: "home" },
        values: { pageId: doc.homePageId, leftOutOn: "footer", leftOutId: "target" },
      };
      return describeDetail(finding, doc, library, false);
    };

    expect(goingTo(own.type)).toBe(
      "Goes to “Price card”, which can't be shown on your website. Change or remove the link",
    );
    expect(goingTo("NoSuchComponent")).toBe(
      "Goes to a section or element this version of Webforge can't show. Update Webforge, or change the link",
    );
  });

  it("names the section that isn't published, by its name in Layers if it has one (#2872)", () => {
    const doc = site();
    const hiddenIn = (props: object): SiteDoc => ({
      ...doc,
      layout: {
        header: [],
        footer: [{ type: "Section", props: { id: "times", hidden: true, ...props } }],
      },
    });
    const finding: Finding = {
      key: "k",
      place: { kind: "menu", itemId: "home" },
      values: { pageId: doc.homePageId, hiddenOn: "footer", hiddenId: "times" },
    };
    const inWords = (of: SiteDoc) => describeDetail(finding, of, siteLibrary, false);

    expect(inWords(hiddenIn({ layerName: "Opening times" }))).toBe(
      "Goes to “Opening times”, which isn't published",
    );
    expect(inWords(hiddenIn({}))).toBe("Goes to “Section”, which isn't published");
    expect(inWords(doc)).toBeUndefined();
  });

  it("says why an item won't be on the website, naming one this version can't show (#2937)", () => {
    const doc = site();
    doc.layout.header.push(testNode("FromANewerVersion", "later"));
    const place = { kind: "element", on: "header", nodeId: "later" } as const;
    const why = (leftOut: string) =>
      describeDetail(at(place, { leftOut }), doc, siteLibrary, false);
    expect(describePlace(at(place), doc, siteLibrary)).toBe(
      "Item that can’t be shown in the Header",
    );
    expect(why("unknown")).toBe(
      "This version of Webforge can't show it. Update Webforge, or remove it",
    );
    expect(why("values")).toBe("It shows nothing with what's in its fields");
    expect(why("empty")).toBe("It shows nothing with what's in its fields");
    expect(why("loose-in-table")).toBe("Its code has something in a table that isn't in a cell");
    expect(why("something else")).toBeUndefined();
  });

  it("says a linked picture without alt text is a link with no name (#1541)", () => {
    const place = { kind: "element", on: "home" as PageId, nodeId: "logo" } as const;
    expect(inAdvanced(at(place, { image: "logo.png", mediaId: "logo", linked: 1 }))).toBe(
      "This image is a link, and without alt text its link has no name",
    );
  });

  it("gives a ratio, a size in pixels or in MB, or nothing", () => {
    const place = { kind: "theme", setting: "colors.primary" } as const;
    expect(inAdvanced(at(place, { ratio: 2.1, required: 4.5 }))).toBe("2.1:1, needs 4.5:1");
    // An icon's or a logo's, which needs less than text (#670).
    expect(inAdvanced(at(place, { ratio: 2.48, required: 3, drawn: "graphic" }))).toBe(
      "2.48:1, needs 3:1 for an icon or logo",
    );
    // Text on a gradient, at its harder end, with a colour that reads on both if one does (CT-13).
    expect(inAdvanced(at(place, { ratio: 1, required: 4.5, on: "gradient" }))).toBe(
      "1:1 at one end of its gradient, needs 4.5:1",
    );
    expect(
      inAdvanced(
        at(place, { ratio: 3.2, required: 4.5, on: "gradient", suggested: "primary-900" }),
      ),
    ).toBe(
      "3.2:1 at one end of its gradient, needs 4.5:1. As the text's colour, Brand, shade 900 reads on both ends",
    );
    expect(inAdvanced(at(place, { width: 6000, height: 4000 }))).toBe("6000 × 4000 pixels");
    expect(inAdvanced(at(place, { bytes: 12_500_000 }))).toMatch(/12\.5/);
    expect(inAdvanced(at(place))).toBeUndefined();
    expect(inAdvanced(at(place, { name: "x" }))).toBeUndefined();
    // A file from another website, by its address (3.9).
    expect(inAdvanced(at(place, { url: "https://cdn.example.com/a.js", kind: "script" }))).toBe(
      "https://cdn.example.com/a.js",
    );
    // One that can't be allowed, as Settings take https:// only.
    expect(inAdvanced(at(place, { url: "http://cdn.example.com/a.js", kind: "script" }))).toBe(
      "http://cdn.example.com/a.js: change it to https://, or remove it",
    );
    // A stylesheet rule that matches nothing, by its selector (6.8).
    expect(inAdvanced(at(place, { selector: ".heor" }))).toBe(
      ".heor: nothing on your site matches it",
    );
  });

  it("gives a page's main headings, and the page it shares a title or description with (3.17)", () => {
    const place = { kind: "page", pageId: "page-about" as PageId } as const;
    expect(inAdvanced(at(place, { headings: 0 }))).toBe(
      "No main heading: add a large Heading or a Hero",
    );
    expect(inAdvanced(at(place, { headings: 3 }))).toBe(
      "3 main headings: keep one large Heading or Hero",
    );
    expect(inAdvanced(at(place, { sameAs: "menu/cakes.html" }))).toBe(
      "The same as “menu/cakes.html”",
    );
  });

  it("says why an example is to be checked, with or without a detail (#1228, #1449)", () => {
    const place = { kind: "element", on: "footer", nodeId: "small" } as const;
    expect(inAdvanced(at(place, { exampleText: "Margaret", example: "Saturday" }))).toBe(
      "Saturday looks like an example",
    );
    expect(inAdvanced(at(place, { exampleText: "Owen" }))).toBe(
      "Marked as an example until you check it",
    );
  });

  it("gives a rating that's to be checked (#1532)", () => {
    const place = { kind: "element", on: "footer", nodeId: "small" } as const;
    expect(inAdvanced(at(place, { exampleRating: "4.9" }))).toBe(
      "Rated 4.9 out of 5, marked as an example until you check it",
    );
  });

  it("gives the year a published site shows (F-CM-8)", () => {
    const place = { kind: "element", on: "footer", nodeId: "copyright" } as const;
    expect(inAdvanced(at(place, { publishedYear: 2026 }))).toBe("Shows 2026");
  });

  it("shows no ratio and no file name in Simple mode, saying where on a gradient (#1738)", () => {
    const theme = { kind: "theme", setting: "colors.primary" } as const;
    const doc = site();
    const home = doc.pages[doc.homePageId];
    if (home === undefined) throw new Error("The starter site has no Home page");
    const page = { kind: "page", pageId: doc.homePageId } as const;
    const same = at(page, { sameAs: "index.html", samePage: home.id });
    const details = [
      inSimple(at(theme, { ratio: 2.1, required: 4.5 })),
      inSimple(at(theme, { ratio: 2.48, required: 3, drawn: "graphic" })),
      inSimple(at(theme, { ratio: 1, required: 4.5, on: "gradient" })),
      inSimple(at(theme, { ratio: 3.2, required: 4.5, on: "gradient", suggested: "primary-900" })),
      inSimple(at(theme, { ratio: 1.1, required: 4.5, how: "behind" })),
      inSimple(at(theme, { ratio: 1.1, required: 4.5, how: "hovered" })),
      inSimple(at(theme, { ratio: 1.1, required: 4.5, how: "inBox" })),
      describeDetail(same, doc, siteLibrary, false),
    ];
    expect(details).toEqual([
      undefined,
      undefined,
      // A gradient's says where, as the colour field does.
      "Hard to read at one end of its gradient",
      "Hard to read at one end of its gradient; as the text's colour, Brand, shade 900 reads on both ends",
      // Text on a Background, as a text's; where else it's hard to read is said (#2980).
      undefined,
      "Hard to read with the pointer on it",
      "Hard to read in the boxes inside it",
      `The same as “${home.title}”`,
    ]);
    expect(simpleModeCodes(details.filter((each) => each !== undefined))).toEqual([]);
    expect(inAdvanced(at(theme, { ratio: 1.1, required: 4.5, how: "hovered" }))).toBe(
      "1.1:1 with the pointer on it, needs 4.5:1",
    );
    expect(inAdvanced(at(theme, { ratio: 1.1, required: 4.5, how: "inBox" }))).toBe(
      "1.1:1 in the boxes inside it, needs 4.5:1",
    );
    // An icon's says so there, and where, as a text's does (#3009).
    const icon = { ratio: 1.1, required: 3, drawn: "graphic" };
    expect(inSimple(at(theme, { ...icon, how: "behind" }))).toBeUndefined();
    expect(inAdvanced(at(theme, { ...icon, how: "behind" }))).toBe(
      "1.1:1, needs 3:1 for an icon or logo",
    );
    expect(inSimple(at(theme, { ...icon, how: "hovered" }))).toBe(
      "Hard to see with the pointer on it",
    );
    expect(inAdvanced(at(theme, { ...icon, how: "hovered" }))).toBe(
      "1.1:1 with the pointer on it, needs 3:1 for an icon or logo",
    );
    expect(inSimple(at(theme, { ...icon, how: "inBox" }))).toBe(
      "Hard to see in the boxes inside it",
    );
    expect(inAdvanced(at(theme, { ...icon, how: "inBox" }))).toBe(
      "1.1:1 in the boxes inside it, needs 3:1 for an icon or logo",
    );
    // Advanced mode names the file, as before.
    expect(describeDetail(same, doc, siteLibrary, true)).toBe("The same as “index.html”");
  });
});

describe("a finding in a list's item (#2942)", () => {
  const team = teamComponent();
  const library = withStoredComponents(siteLibrary, [team]);
  const doc = starterSite({ name: "Rosa's" });
  doc.pages[doc.homePageId]?.doc.content.push(
    testNode(team.type, "team", {
      members: [
        { id: "a", name: "Rosa" },
        { id: "b", photo: { mediaId: "x" } },
        { id: "c", bio: `<p>${"Bakes <b>bread</b> ".repeat(9)}</p>` },
      ],
    }),
  );
  const place = (index: number, id?: string, list = "members"): string =>
    describePlace(
      at({
        kind: "element",
        on: doc.homePageId,
        nodeId: "team",
        item: { list, index, ...(id === undefined ? {} : { id }), field: "photo" },
      }),
      doc,
      library,
    );

  it("names the item by its text, else its number, and what it's in", () => {
    expect(place(0, "a")).toBe("Member “Rosa” in Team cards on “Rosa's”");
    expect(place(1, "b")).toBe("Member 2 in Team cards on “Rosa's”");
    // By its id wherever it's been moved to, and by its place with none.
    expect(place(2, "a")).toBe("Member “Rosa” in Team cards on “Rosa's”");
    expect(place(1)).toBe("Member 2 in Team cards on “Rosa's”");
  });

  it("cuts a long text, and names the element alone for an item or a list that has gone", () => {
    expect(place(2, "c")).toBe(
      "Member “Bakes bread Bakes bread Bakes bread Bak…” in Team cards on “Rosa's”",
    );
    expect(place(0, "gone")).toBe("Team cards on “Rosa's”");
    expect(place(0, "a", "prices")).toBe("Team cards on “Rosa's”");
  });

  it("tells two form fields with the same choices apart, by their labels", () => {
    const form = starterSite({ name: "Rosa's" });
    const times = { kind: "select", options: ["a", "b"].map((id) => ({ id, label: `${id} 9am` })) };
    const examples = { "options.a.label": true, "options.b.label": true };
    form.pages[form.homePageId]?.doc.content.push(
      testNode("FormField", "from", { ...times, label: "From", examples }),
      testNode("FormField", "to", { ...times, label: "To", examples }),
    );
    const { results } = checkSite({ site: form, catalogue: catalogueWith([team]) }, "publish");
    const found = results.find(({ rule }) => rule === "sampleDetails")?.findings ?? [];
    expect(found.map((each) => describePlace(each, form, library))).toEqual([
      "Form field “From” on “Rosa's”",
      "Form field “To” on “Rosa's”",
    ]);
  });

  it("says every detail This Is Correct confirms, and how many more there are", () => {
    const detail = (named: readonly { text: string; words?: true }[], more?: number) =>
      describeDetail(
        {
          ...at({ kind: "element", on: doc.homePageId, nodeId: "team" }),
          examples: {
            elements: [{ nodeId: "team", marks: ["members.a.bio"] }],
            named,
            ...(more === undefined ? {} : { more }),
          },
        },
        doc,
        library,
        false,
      );
    expect(detail([{ text: "£45" }])).toBe("£45 looks like an example");
    expect(detail([{ text: "£45" }, { text: "Our best", words: true }])).toBe(
      "£45 and “Our best” look like examples",
    );
    expect(detail([{ text: "£45" }], 3)).toBe("£45 and 3 more look like examples");
  });

  it("says how large a page is on a phone, and what its largest part is (#2286)", () => {
    const page: Finding["place"] = { kind: "page", pageId: doc.homePageId };
    const largest = (part: string) =>
      inSimple(at(page, { pageBytes: 2_000_000, largest: part, largestBytes: 1_900_000 }));
    expect(largest("picture")).toBe("2 MB. The largest part is an image, 1.9 MB");
    expect(largest("fonts")).toBe("2 MB. The largest part is fonts, 1.9 MB");
    // A part this version has no words for: the size alone, never the part's own name.
    expect(largest("video")).toBe("2 MB");
  });

  it("names the heaviest font of a page with a lot of them (#2286)", () => {
    const fonts = { fontsBytes: 500_000, font: "Noto Serif", fontBytes: 300_000 };
    expect(inSimple(at({ kind: "theme", setting: "fonts.body" }, fonts))).toBe(
      "500 KB on one page. The largest is Noto Serif, 300 KB",
    );
  });
});
