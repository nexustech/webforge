import { type NodeDoc, ownDrawingKey } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { catalogueWith, drawnForBuild } from "./catalogue-data.js";
import { type HeadingKind, mainHeadingsOf, pageHeadings } from "./main-heading.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml, renderPage } from "./render-static.js";
import { sanitizeStoredRichText } from "./rich-text-html.js";
import type { RenderContext } from "./schema.js";
import { withStoredComponents } from "./stored-component.js";
import { PageHeadingHere, SectionTitle } from "./typography.js";

// As it is, and counting how often it's asked.
vi.mock("./rich-text-html.js", async (original) => {
  const real = await original<typeof import("./rich-text-html.js")>();
  return { ...real, sanitizeStoredRichText: vi.fn(real.sanitizeStoredRichText) };
});

/** `<h1>` start tags in `html`. */
const h1s = (html: string) => html.match(/<h1[\s>]/gi)?.length ?? 0;

describe("a component's main heading (#982)", () => {
  it("is what its definition says, for every component in every choice of its options", () => {
    let id = 0;
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      // Its text in words and its own HTML a heading, so a heading it writes has something in it.
      const base: NodeDoc["props"] = { ...structuredClone(def.defaults), id: "" };
      for (const [name, field] of Object.entries(def.fields)) {
        if (field.kind === "text" || field.kind === "richtext") base[name] = "Rosa's Bakery";
        if (field.kind === "code") base[name] = "<h1>Prices</h1>";
      }
      const choices = Object.entries(def.fields).flatMap(([name, field]) =>
        // Its own options: the Appearance group and the deeper ones draw no heading of their own.
        field.kind === "select" && field.optionGroup === undefined && !name.startsWith("look")
          ? field.options.map((option) => ({ [name]: option.value }))
          : [],
      );
      for (const choice of [{}, ...choices]) {
        const props = { ...base, ...choice, id: `n${id++}` };
        const html = renderNodesToHtml([{ type, props }], siteLibrary, EDITOR_RENDER_CONTEXT);
        expect(mainHeadingsOf(def.mainHeading, props), `${type} ${JSON.stringify(choice)}`).toBe(
          h1s(html),
        );
      }
    }
    // Some 60 components, each in each of its own options: a few hundred renders.
  }, 60_000);

  it("counts a field's words, its HTML's headings, and nothing while `when` doesn't hold", () => {
    const heading = { field: "text", when: { size: "large" } };
    expect(mainHeadingsOf(heading, { text: "Menu", size: "large" })).toBe(1);
    expect(mainHeadingsOf(heading, { text: "Menu", size: "medium" })).toBe(0);
    expect(mainHeadingsOf(heading, { text: "<br>", size: "large" })).toBe(0);
    const code = { field: "code", html: true } as const;
    expect(mainHeadingsOf(code, { code: "<h1>A</h1><H1 class='x'>B</H1><h10>" })).toBe(2);
    expect(mainHeadingsOf(code, { code: 3 })).toBe(0);
    expect(mainHeadingsOf(undefined, { text: "Menu" })).toBe(0);
  });
});

/** A node of `type` with `props`, its id `id`. */
const node = (type: string, id: string, props: Record<string, unknown> = {}): NodeDoc => ({
  type,
  props: { ...props, id },
});

/** The kinds the rule's tests know: a Hero, a Heading, a titled section and an untitled one. */
const KINDS: Readonly<Record<string, HeadingKind>> = {
  Hero: { mainHeading: { field: "title" } },
  Heading: { mainHeading: { field: "text", when: { size: "large" } } },
  TextSection: { titleField: "title" },
  Section: {},
  FooterColumn: { noMainHeading: true },
};
const kindOf = (type: string) => KINDS[type];

describe("a page's main heading (#1173)", () => {
  const hero = node("Hero", "hero", { title: "Fresh bread" });
  const story = node("TextSection", "story", { title: "Our story" });
  const menu = node("TextSection", "menu", { title: "What we serve" });

  it("is its own where it has one: a Hero, or a large Heading at any depth", () => {
    expect(pageHeadings([[], [hero, story], []], kindOf)).toEqual({ own: 1, promoted: undefined });
    const large = node("Section", "s", {
      content: [node("Heading", "h", { text: "Menu", size: "large" })],
    });
    expect(pageHeadings([[], [story, large], []], kindOf)).toEqual({ own: 1, promoted: undefined });
  });

  it("is the first section title where it has none of its own, a later one where the first has none", () => {
    expect(pageHeadings([[], [story, menu], []], kindOf)).toEqual({ own: 0, promoted: "story" });
    const untitled = node("TextSection", "untitled", { title: "<br>" });
    const medium = node("Section", "s", {
      content: [node("Heading", "h", { text: "Menu", size: "medium" })],
    });
    expect(pageHeadings([[], [medium, untitled, menu], []], kindOf)).toEqual({
      own: 0,
      promoted: "menu",
    });
  });

  it("leaves out hidden ones, its own and titled sections alike", () => {
    const hidden = (doc: NodeDoc) => ({ ...doc, props: { ...doc.props, hidden: true } });
    expect(pageHeadings([[], [hidden(hero), hidden(story), menu], []], kindOf)).toEqual({
      own: 0,
      promoted: "menu",
    });
  });

  it("looks in the Header, the content and the Footer, in that order", () => {
    // A post's Blog design, drawn in the Header's region on the canvas, comes first.
    const design = node("TextSection", "design", { title: "From the blog" });
    expect(pageHeadings([[design], [story], []], kindOf).promoted).toBe("design");
    expect(pageHeadings([[], [], [story]], kindOf).promoted).toBe("story");
    expect(pageHeadings([[], [], [hero]], kindOf)).toEqual({ own: 1, promoted: undefined });
  });

  it("is never in a Footer column: a large Heading there leaves the page its own (5.39)", () => {
    const column = node("FooterColumn", "c", {
      content: [node("Heading", "h", { text: "Visit us", size: "large" })],
    });
    const footer = node("Footer", "f", { columns: [column] });
    expect(pageHeadings([[], [story], [footer]], kindOf)).toEqual({ own: 0, promoted: "story" });
    expect(pageHeadings([[], [hero], [footer]], kindOf)).toEqual({ own: 1, promoted: undefined });
  });

  it("is none on an empty page, or one with no title anywhere", () => {
    expect(pageHeadings([[], [], []], kindOf)).toEqual({ own: 0, promoted: undefined });
    const untitled = node("Section", "s", { content: [] });
    expect(pageHeadings([[], [untitled], []], kindOf)).toEqual({ own: 0, promoted: undefined });
  });
});

describe("a section's title as the page's main heading (#1173)", () => {
  it("is an h1 in a section title's look, for every section with a title field", () => {
    const titled = Object.entries(siteLibrary.components).filter(
      ([, def]) => def.titleField !== undefined,
    );
    expect(titled.length).toBeGreaterThan(15);
    for (const [type, def] of titled) {
      const props = {
        ...structuredClone(def.defaults),
        id: "titled",
        [def.titleField ?? ""]: "Our story",
      };
      const doc = { type, props };
      const promoted = renderNodesToHtml([doc], siteLibrary, {
        ...EDITOR_RENDER_CONTEXT,
        pageHeading: "titled",
      });
      const plain = renderNodesToHtml([doc], siteLibrary, EDITOR_RENDER_CONTEXT);
      expect(h1s(promoted), type).toBe(1);
      expect(promoted, type).toMatch(/<h1 class="font-heading text-h2[^"]*">Our story<\/h1>/);
      // Only tags change: the title's to h1, and its small titles' to h2, the next level (#1922).
      const tags = (html: string) => html.replace(/<(\/?)h[1-3]/g, "<$1hN");
      expect(tags(promoted), type).toBe(tags(plain));
      expect(promoted, type).not.toMatch(/<h3 class="font-heading text-h3">/);
    }
  });

  it("is only the first section's: later sections and smaller titles keep their levels", () => {
    const features = {
      type: "Features",
      props: {
        ...structuredClone(siteLibrary.components.Features?.defaults ?? {}),
        id: "features",
        title: "Why people come back",
      },
    };
    const story = { type: "TextSection", props: { id: "story", title: "Our story" } };
    const { main } = renderPage(
      { header: [], content: [features, story], footer: [] },
      siteLibrary,
      EDITOR_RENDER_CONTEXT,
    );
    expect(main.match(/<h1[^>]*>[^<]*<\/h1>/g)).toEqual([
      '<h1 class="font-heading text-h2">Why people come back</h1>',
    ]);
    expect(main).toContain(">Our story</h2>");
    // The Features' own items keep their small titles' look, one level under its h1 (#1922).
    expect(main).toMatch(/<h2 class="font-heading text-h3">/);
    expect(main).not.toMatch(/<h3 class="font-heading text-h3">/);
  });

  it("is the page's own where its only large Heading is in the Footer, an h2 at the same size (5.39)", () => {
    const footer = {
      type: "Footer",
      props: {
        ...structuredClone(siteLibrary.components.Footer?.defaults ?? {}),
        id: "footer",
        columns: [
          {
            type: "FooterColumn",
            props: {
              id: "column",
              content: [
                { type: "Heading", props: { id: "visit", text: "Visit us", size: "large" } },
              ],
            },
          },
        ],
      },
    };
    const story = { type: "TextSection", props: { id: "story", title: "Our story" } };
    const regions = { header: [], content: [story], footer: [footer] };
    const page = renderPage(regions, siteLibrary, EDITOR_RENDER_CONTEXT);
    // The canvas and Site Check take it from the same rule.
    expect(
      pageHeadings(
        [regions.header, regions.content, regions.footer],
        (type) => siteLibrary.components[type],
      ),
    ).toEqual({ own: 0, promoted: "story" });
    expect(page.main.match(/<h1[^>]*>[^<]*<\/h1>/g)).toEqual([
      '<h1 class="font-heading text-h2">Our story</h1>',
    ]);
    expect(h1s(page.footer)).toBe(0);
    // A large Heading's look, at level 2.
    const large = renderNodesToHtml(
      [{ type: "Heading", props: { id: "h", text: "Visit us", size: "large" } }],
      siteLibrary,
      EDITOR_RENDER_CONTEXT,
    );
    expect(page.footer).toContain(large.replace(/<(\/?)h1/g, "<$1h2"));
  });

  it("is none on a page with a Hero, whose title is its main heading", () => {
    const hero = {
      type: "Hero",
      props: { ...structuredClone(siteLibrary.components.Hero?.defaults ?? {}), id: "hero" },
    };
    const story = { type: "TextSection", props: { id: "story", title: "Our story" } };
    const { main } = renderPage(
      { header: [], content: [hero, story], footer: [] },
      siteLibrary,
      EDITOR_RENDER_CONTEXT,
    );
    expect(h1s(main)).toBe(1);
    expect(main).toContain(">Our story</h2>");
  });
});

describe("heading levels under the page's main heading (#1922)", () => {
  const titles = (promoted: boolean) =>
    renderToStaticMarkup(
      <PageHeadingHere value={promoted}>
        <SectionTitle>What we serve</SectionTitle>
        <SectionTitle size="small">Breakfast</SectionTitle>
      </PageHeadingHere>,
    );

  it("makes a small title an h2 in the section that holds the page's h1, in a small title's look", () => {
    expect(titles(true)).toBe(
      '<h1 class="font-heading text-h2">What we serve</h1><h2 class="font-heading text-h3">Breakfast</h2>',
    );
    // Everywhere else it stays an h3, under its section's h2.
    expect(titles(false)).toBe(
      '<h2 class="font-heading text-h2">What we serve</h2><h3 class="font-heading text-h3">Breakfast</h3>',
    );
  });

  it("makes Latest posts' post titles h2 where its title is the page's h1, else h3", () => {
    const latest: NodeDoc = {
      type: "LatestPosts",
      props: {
        ...structuredClone(siteLibrary.components.LatestPosts?.defaults ?? {}),
        id: "latest",
        title: "News",
        showPicture: false,
      },
    };
    const context: RenderContext = {
      ...EDITOR_RENDER_CONTEXT,
      posts: () => ({
        id: "blog",
        name: "Blog",
        folder: "blog",
        items: [
          {
            pageId: "p1",
            path: "blog/opening",
            values: { title: { kind: "text", text: "Opening day" } },
          },
        ],
      }),
    };
    const promoted = renderNodesToHtml([latest], siteLibrary, {
      ...context,
      pageHeading: "latest",
    });
    const plain = renderNodesToHtml([latest], siteLibrary, context);
    expect(promoted).toMatch(/<h1 class="font-heading text-h2[^"]*">News<\/h1>/);
    expect(promoted).toMatch(/<h2[^>]*>(<a[^>]*>)?Opening day/);
    expect(promoted).not.toMatch(/<h3[\s>]/);
    // Under its section's h2, as before.
    expect(plain).toMatch(/<h3[^>]*>(<a[^>]*>)?Opening day/);
  });

  it("makes a Footer column's title an h2, in a small title's look", () => {
    expect(
      renderToStaticMarkup(
        <SectionTitle size="small" level="h2">
          Visit
        </SectionTitle>,
      ),
    ).toBe('<h2 class="font-heading text-h3">Visit</h2>');
  });

  it("makes a Heading in a Footer column an h2 at every size, keeping each size's look", () => {
    const footer = (size: string) =>
      renderPage(
        {
          header: [],
          content: [],
          footer: [
            {
              type: "Footer",
              props: {
                ...structuredClone(siteLibrary.components.Footer?.defaults ?? {}),
                id: "footer",
                columns: [
                  {
                    type: "FooterColumn",
                    props: {
                      id: "column",
                      content: [{ type: "Heading", props: { id: "h", text: "Explore", size } }],
                    },
                  },
                ],
              },
            },
          ],
        },
        siteLibrary,
        EDITOR_RENDER_CONTEXT,
      ).footer;
    const page = (size: string) =>
      renderNodesToHtml(
        [{ type: "Heading", props: { id: "h", text: "Explore", size } }],
        siteLibrary,
        EDITOR_RENDER_CONTEXT,
      );
    const LOOK = { large: "text-h1", medium: "text-h2", small: "text-h3" } as const;
    const LEVEL = { large: "h1", medium: "h2", small: "h3" } as const;
    for (const size of ["large", "medium", "small"] as const) {
      expect(footer(size), size).toMatch(
        new RegExp(`<h2 class="[^"]*${LOOK[size]}[^"]*">Explore</h2>`),
      );
      expect(page(size), size).toMatch(
        new RegExp(`<${LEVEL[size]} class="[^"]*${LOOK[size]}[^"]*">Explore</${LEVEL[size]}>`),
      );
    }
  });
});

describe("a main heading one of the site's own components drew (C5, #2163)", () => {
  const own = testComponent("banner0000000000", { place: "section" });
  const drawings = {
    [ownDrawingKey(own, { text: "Cakes" })]: { html: '<h1 class="p-2">Cakes</h1>' },
    [ownDrawingKey(own, { text: "Buns" })]: { html: "<h2>Buns</h2>" },
    [ownDrawingKey(own, { text: "" })]: { html: "<h1></h1>" },
    // Its title cleared, with more to show: an empty one is no heading of the page's.
    [ownDrawingKey(own, { text: "Tea" })]: { html: '<h1 class="p-2"> <b></b></h1><p>Tea</p>' },
    [ownDrawingKey(own, { text: "Logo" })]: {
      html: '<h1><img src="data:image/png;base64,AA=="></h1>',
    },
    [ownDrawingKey(own, { text: "Pies" })]: { problem: "code" as const },
    // In a button that goes nowhere, which a website leaves out.
    [ownDrawingKey(own, { text: "Order" })]: { html: '<p>Tarts</p><a class="btn"><h1>Go</h1></a>' },
  };
  const library = withStoredComponents(siteLibrary, [own], drawnForBuild(drawings));
  const page = (text: string): NodeDoc[] => [
    testNode("TextSection", "t", { title: "Our story" }),
    testNode(own.type, "own", { text }),
  ];

  it("is the page's, so no section's title is made one", () => {
    const html = (text: string) =>
      renderPage({ header: [], content: page(text), footer: [] }, library, EDITOR_RENDER_CONTEXT)
        .main;
    expect(html("Cakes")).toMatch(/<h2[^>]*>Our story[\s\S]*<h1 class="p-2">Cakes/);
    expect(h1s(html("Cakes"))).toBe(1);
    expect(html("Buns")).toMatch(/<h1[^>]*>Our story/);
    expect(html("Order")).toMatch(/<h1[^>]*>Our story[\s\S]*Tarts/);
    expect(h1s(html("Order"))).toBe(1);
    expect(html("Tea")).toMatch(/<h1[^>]*>Our story/);
  });

  it("is counted alike by the build's list, Site Check's catalogue and the canvas", () => {
    const canvas = withStoredComponents(siteLibrary, [own]);
    const kinds = catalogueWith([own], drawnForBuild(drawings));
    for (const [text, count] of [
      ["Cakes", 1],
      ["Buns", 0],
      ["", 0],
      ["Pies", 0],
      ["Order", 0],
      ["Tea", 0],
      ["Logo", 1],
    ] as const) {
      const found = { own: count, promoted: count === 0 ? "t" : undefined };
      const drawing = drawings[ownDrawingKey(own, { text })];
      expect(
        pageHeadings([page(text)], (type) => library.components[type]),
        text,
      ).toEqual(found);
      expect(
        pageHeadings([page(text)], (type) => kinds[type]),
        text,
      ).toEqual(found);
      expect(
        pageHeadings(
          [page(text)],
          (type) => canvas.components[type],
          (id) => (id === "own" ? drawing : undefined),
        ),
        text,
      ).toEqual(found);
    }
    // A picture in its place counts, as a logo's does, and one not chosen doesn't.
    const framed = testComponent("framed0000000000", {
      fields: { photo: { kind: "media", label: "Photo" } },
      defaults: {},
    });
    const kind = withStoredComponents(siteLibrary, [framed]).components[framed.type];
    const drawn = { html: '<h1><img data-wf-field="photo"></h1><p>Hi</p>' };
    expect(kind?.drawnHeadings?.({ photo: { mediaId: "logo" } }, drawn)).toBe(1);
    expect(kind?.drawnHeadings?.({}, drawn)).toBe(0);
    // Not drawn yet, nothing is said of it.
    expect(pageHeadings([page("Cakes")], (type) => canvas.components[type]).own).toBe(0);
  });

  it("cleans a rich text no more often for a thousand of them than for one", () => {
    const text = testComponent("titled0000000000", {
      fields: { blurb: { kind: "richtext", label: "Text" } },
      defaults: {},
    });
    const kind = withStoredComponents(siteLibrary, [text]).components[text.type];
    const cleanings = (headings: number) => {
      const heading = '<h1><div data-wf-field="blurb"></div></h1>';
      const drawn = { html: `<p>Hi</p>${heading.repeat(headings)}` };
      vi.mocked(sanitizeStoredRichText).mockClear();
      expect(kind?.drawnHeadings?.({ blurb: "<p></p>" }, drawn)).toBe(0);
      return vi.mocked(sanitizeStoredRichText).mock.calls.length;
    };

    expect(cleanings(1)).toBeGreaterThan(0);
    expect(cleanings(1_000)).toBe(cleanings(1));
  });
});
