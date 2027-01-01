import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type AnchorClash, anchorTaken, changeAnchor } from "./anchor-links.js";
import { eachLink, findBrokenLinks, type KeptElement } from "./broken-links.js";
import type { NodeDoc } from "./documents.js";
import { type CollectionId, newId, type PageId, type SharedSectionId } from "./ids.js";
import { eachNode } from "./node-tree.js";
import { expandSharedCopies, SHARED_COPY_TYPE } from "./shared-sections.js";
import type { PageEntry, SiteDoc } from "./site-doc.js";
import { elementAt } from "./site-elements.js";
import { testNode, testSite } from "./testing.js";

const OLD = "opening-times";
const NEW = "opening-hours";
const ONE = "one" as PageId;
const POST = "post" as PageId;
const SHARED = "shared-hours" as SharedSectionId;
const LINKS = "shared-links" as SharedSectionId;
const BLOG = "blog" as CollectionId;

const section = (id: string, anchorId?: string, more: Record<string, unknown> = {}): NodeDoc =>
  testNode("Section", id, {
    ...(anchorId === undefined ? {} : { advanced: { anchorId } }),
    content: [],
    ...more,
  });

const copy = (id: string, anchorSuffix?: string): NodeDoc =>
  testNode(SHARED_COPY_TYPE, id, {
    sharedSectionId: SHARED,
    ...(anchorSuffix === undefined ? {} : { anchorSuffix }),
  });

const link = (pageId: PageId, anchor: string) => ({ kind: "page", pageId, anchor });

const richLink = (pageId: PageId, anchor: string, words = "times") =>
  `<a href="webforge:page/${pageId}#${anchor}">${words}</a>`;

/** What each place of a site holds; a place left out holds nothing. */
type Places = {
  readonly home?: NodeDoc[];
  readonly one?: NodeDoc[];
  readonly post?: NodeDoc[];
  readonly header?: NodeDoc[];
  readonly footer?: NodeDoc[];
  readonly shared?: NodeDoc;
  readonly links?: NodeDoc;
  readonly before?: NodeDoc[];
  readonly after?: NodeDoc[];
  readonly menu?: unknown[];
};

/** A site with a page *one*, a Blog with a post, two shared sections and its own menu. */
function siteOf(places: Places): SiteDoc {
  const base = testSite(places.home ?? []);
  const home = base.pages[base.homePageId];
  if (home === undefined) throw new Error("no home page");
  const page = (id: PageId, content: NodeDoc[], more: Partial<PageEntry> = {}) =>
    ({
      ...home,
      id,
      slug: id,
      title: id,
      doc: { root: { props: {} }, content },
      ...more,
    }) as PageEntry;
  return {
    ...base,
    pages: {
      ...base.pages,
      [ONE]: page(ONE, places.one ?? []),
      [POST]: page(POST, places.post ?? [], { collection: BLOG } as Partial<PageEntry>),
    },
    pageOrder: [...base.pageOrder, ONE, POST],
    layout: { header: places.header ?? [], footer: places.footer ?? [] },
    sharedSections: {
      [SHARED]: { id: SHARED, name: "Hours", section: places.shared ?? section("empty") },
      [LINKS]: { id: LINKS, name: "Links", section: places.links ?? section("empty-too") },
    },
    collections: {
      [BLOG]: {
        id: BLOG,
        preset: "blog",
        name: "News",
        folder: "blog",
        fields: [],
        design: { before: places.before ?? [], after: places.after ?? [] },
      },
    },
    menu: { follows: "custom", items: places.menu ?? [] } as unknown as SiteDoc["menu"],
  };
}

/** Every kind of field a link can be in, each going to `anchor` on `pageId`; ids start with `at`. */
const linkingNodes = (at: string, pageId: PageId, anchor: string): NodeDoc[] => [
  testNode("Button", `${at}-button`, { link: link(pageId, anchor) }),
  testNode("Text", `${at}-text`, {
    text: `<p>See ${richLink(pageId, anchor)} and ${richLink(pageId, anchor, "again")}</p>`,
  }),
  testNode("Gallery", `${at}-gallery`, {
    items: [{ id: "1", link: link(pageId, anchor), caption: richLink(pageId, anchor) }],
  }),
  testNode("custom:mine", `${at}-custom`, {
    go: link(pageId, anchor),
    rows: [{ id: "x", to: link(pageId, anchor) }],
  }),
  section(`${at}-section`, undefined, {
    content: [testNode("Button", `${at}-nested`, { link: link(pageId, anchor) })],
  }),
];

/** `places` and, beside what's in each, links to `anchor` on `pageId` from everywhere one can be. */
function linkedFromEverywhere(pageId: PageId, anchor: string, places: Places = {}): SiteDoc {
  const from = (at: string, own: NodeDoc[] = []) => [...own, ...linkingNodes(at, pageId, anchor)];
  const item = () => ({
    id: newId("menuItem"),
    kind: "section",
    hidden: false,
    label: "Times",
    link: link(pageId, anchor),
  });
  return siteOf({
    ...places,
    home: from("home", places.home),
    one: from("one", places.one),
    post: from("post", places.post),
    header: from("header", places.header),
    footer: from("footer", places.footer),
    links: section("links", undefined, { content: from("links") }),
    before: from("before", places.before),
    after: from("after", places.after),
    menu: [
      item(),
      { id: newId("menuItem"), kind: "group", label: "More", hidden: false, children: [item()] },
    ],
  });
}

/** Every link to a section: where it is and what it goes to. */
function sectionLinks(site: SiteDoc): string[] {
  const found: string[] = [];
  eachLink(site, (on, nodeId, target, at) => {
    if (target.kind !== "page" || target.anchor === undefined) return;
    found.push(`${on} ${nodeId} ${at} → ${target.pageId}#${target.anchor}`);
  });
  return found;
}

/** A copy of `site`, which a change can write to as to a draft. */
const copied = (site: SiteDoc): SiteDoc => JSON.parse(JSON.stringify(site)) as SiteDoc;

/** `site` with `element`'s anchor as `next`, and whether it changed. */
function changed(site: SiteDoc, element: KeptElement, next = NEW) {
  const before = copied(site);
  const after = copied(site);
  const done = changeAnchor(after, site, element, next);
  expect(site).toEqual(before);
  return { done, after };
}

const anchorAt = (site: SiteDoc, { on, nodeId }: KeptElement) =>
  elementAt(site, on, nodeId)?.props.advanced?.anchorId;

describe("changeAnchor (#3225)", () => {
  const HOME = testSite().homePageId;
  const cases: readonly {
    readonly name: string;
    readonly places: Places;
    readonly element: KeptElement;
    readonly page?: PageId;
  }[] = [
    {
      name: "a section",
      places: { one: [section("times", OLD)] },
      element: { on: ONE, nodeId: "times" },
    },
    {
      name: "an element inside a section",
      places: {
        one: [
          section("s", undefined, {
            content: [testNode("Heading", "times", { advanced: { anchorId: OLD } })],
          }),
        ],
      },
      element: { on: ONE, nodeId: "times" },
    },
    {
      name: "an item of a list",
      places: {
        one: [
          testNode("Faq", "faq", {
            items: [testNode("FaqItem", "times", { advanced: { anchorId: OLD } })],
          }),
        ],
      },
      element: { on: ONE, nodeId: "times" },
    },
    {
      name: "the Header",
      places: { header: [section("times", OLD)] },
      element: { on: "header", nodeId: "times" },
    },
    {
      name: "the Footer",
      places: { footer: [section("times", OLD)] },
      element: { on: "footer", nodeId: "times" },
    },
    {
      name: "a shared section",
      places: { one: [copy("c1")], shared: section("times", OLD) },
      element: { on: SHARED, nodeId: "times" },
    },
    {
      name: "a post's own section",
      places: { post: [section("times", OLD)] },
      element: { on: POST, nodeId: "times" },
      page: POST,
    },
    {
      name: "a Blog's design",
      places: { before: [section("times", OLD)] },
      element: { on: BLOG, nodeId: "times" },
      page: POST,
    },
  ];

  it.each(cases)("points every link at $name's new anchor", ({ places, element, page = ONE }) => {
    const site = linkedFromEverywhere(page, OLD, places);
    const before = sectionLinks(site);
    // Eight places of seven links each, and the menu's two.
    expect(before).toHaveLength(7 * 8 + 2 + 8);
    expect(findBrokenLinks(site)).toEqual([]);

    const { done, after } = changed(site, element);

    expect(done).toBe(true);
    expect(anchorAt(after, element)).toBe(NEW);
    expect(sectionLinks(after)).toEqual(before.map((each) => each.replace(`#${OLD}`, `#${NEW}`)));
    expect(findBrokenLinks(after)).toEqual([]);
    expect(JSON.stringify(after)).not.toContain(OLD);
  });

  it("moves the links to a section set to Don't publish, which stay as they were", () => {
    const element = { on: ONE, nodeId: "times" };
    const site = linkedFromEverywhere(ONE, OLD, { one: [section("times", OLD, { hidden: true })] });

    const { done, after } = changed(site, element);

    expect(done).toBe(true);
    expect(JSON.stringify(after)).not.toContain(OLD);
    expect(findBrokenLinks(after)).toHaveLength(findBrokenLinks(site).length);
  });

  it("leaves links that something else shown on the page still answers", () => {
    const twin = { one: [section("times", OLD), section("twin", OLD)] };
    const site = linkedFromEverywhere(ONE, OLD, twin);

    const { done, after } = changed(site, { on: ONE, nodeId: "times" });

    expect(done).toBe(true);
    expect(sectionLinks(after)).toEqual(sectionLinks(site));
    expect(findBrokenLinks(after)).toEqual([]);
  });

  it("moves them when what else has the anchor isn't published", () => {
    const site = linkedFromEverywhere(ONE, OLD, {
      one: [section("times", OLD), section("twin", OLD, { hidden: true })],
    });

    expect(findBrokenLinks(changed(site, { on: ONE, nodeId: "times" }).after)).toEqual([]);
  });

  it.each([
    ["a short anchor", OLD, `${OLD}-2`, `${NEW}-2`, NEW],
    [
      "one a copy shortens",
      "a".repeat(63),
      `${"a".repeat(62)}-2`,
      `${"b".repeat(62)}-2`,
      "b".repeat(63),
    ],
  ])(
    "gives the links to each copy of a shared section that copy's, for %s",
    (_, old, second, moved, next) => {
      const button = (id: string, page: PageId, anchor: string) =>
        testNode("Button", id, { link: link(page, anchor) });
      const site = siteOf({
        one: [copy("c1"), copy("c2", "2"), button("x1", ONE, old), button("x2", ONE, second)],
        post: [copy("c3"), button("x3", POST, old)],
        shared: section("times", old),
      });
      expect(findBrokenLinks(site)).toEqual([]);

      const { after } = changed(site, { on: SHARED, nodeId: "times" }, next);

      expect(findBrokenLinks(after)).toEqual([]);
      expect(sectionLinks(after).map((each) => each.split("#").at(-1))).toEqual([
        next,
        moved,
        next,
      ]);
    },
  );

  it("changes nothing else in rich text: words, marks, other links and the same anchor elsewhere", () => {
    const text = (anchor: string) =>
      `<p>Caf&eacute; &amp; bar <strong>open <a class="x" href="webforge:page/${ONE}#${anchor}" target="_blank">late</a></strong> ` +
      `${richLink(ONE, anchor)} ${richLink(POST, OLD, "post")} ` +
      `<a href="https://example.com/#${OLD}">out</a> ${OLD}</p>`;
    const words = testNode("Text", "words", { text: text(OLD), examples: { text: true } });
    const site = siteOf({ one: [section("times", OLD), words], post: [section("other", OLD)] });

    const { after } = changed(site, { on: ONE, nodeId: "times" });

    expect(after.pages[ONE]?.doc.content[1]?.props).toEqual({
      id: "words",
      text: text(NEW),
      // No words changed, so they're still an example's.
      examples: { text: true },
    });
  });

  it("keeps the element's classes and attributes, and gives one without an anchor its first", () => {
    const advanced = { className: "wide", attributes: { role: "note" } };
    const site = siteOf({ one: [testNode("Section", "times", { advanced, content: [] })] });

    const { done, after } = changed(site, { on: ONE, nodeId: "times" });

    expect(done).toBe(true);
    expect(after.pages[ONE]?.doc.content[0]?.props.advanced).toEqual({
      ...advanced,
      anchorId: NEW,
    });
  });

  it.each([
    ["an invalid anchor", "times", "Opening hours"],
    ["none", "times", ""],
    ["one something else has", "times", "taken"],
    ["an element that isn't there", "gone", NEW],
  ])("changes nothing for %s", (_, nodeId, next) => {
    const site = linkedFromEverywhere(ONE, OLD, {
      one: [section("times", OLD), section("other", "taken")],
    });

    const { done, after } = changed(site, { on: ONE, nodeId }, next);

    expect(done).toBe(false);
    expect(after).toEqual(site);
  });

  /** What each of the Footer's links goes to, of what's shown: an element's id, each copy's its own. */
  function linkedTo(site: SiteDoc): string[][] {
    return site.layout.footer.flatMap(({ props }) => {
      const to = props.link as ReturnType<typeof link> | undefined;
      if (to === undefined) return [];
      const page = site.pages[to.pageId];
      const design = page?.collection === BLOG ? site.collections[BLOG]?.design.before : undefined;
      const shown = eachNode([
        ...site.layout.header,
        ...(design ?? []),
        ...expandSharedCopies(page?.doc.content ?? [], site.sharedSections),
        ...site.layout.footer,
      ]);
      return [
        Array.from(shown)
          .filter(({ node }) => node.props.hidden !== true)
          .filter(({ node }) => node.props.advanced?.anchorId === to.anchor)
          .map(({ node }) => node.props.id),
      ];
    });
  }

  it("never breaks a link, or sends it elsewhere, whatever has which anchor", () => {
    const anchors = ["a", "b", "a-2", "b-2", "c"] as const;
    type Anchor = (typeof anchors)[number];
    type Held = { anchor: Anchor | undefined; hidden: boolean };
    const anchor = fc.constantFrom(...anchors);
    const held: fc.Arbitrary<Held> = fc.record({
      anchor: fc.option(anchor, { nil: undefined }),
      hidden: fc.boolean(),
    });
    const names = ["home", "one", "post", "header", "footer", "before", "shared"] as const;
    const on: Record<(typeof names)[number], KeptElement["on"]> = {
      home: HOME,
      one: ONE,
      post: POST,
      header: "header",
      footer: "footer",
      before: BLOG,
      shared: SHARED,
    };
    /** A site always tried: what has which anchor, the links, and whose anchor becomes `next`. */
    const tried = (
      has: Record<number, Held>,
      links: ["home" | "one" | "post", Anchor][],
      index: number,
      next: Anchor,
    ): [Held[], typeof links, number, string] => [
      Array.from({ length: 14 }, (_, n) => has[n] ?? { anchor: undefined, hidden: false }),
      links,
      index,
      next,
    ];
    const [home, one, shared] = [0, names.indexOf("one") * 2, names.indexOf("shared") * 2];
    const a = { anchor: "a", hidden: false } as const;
    fc.assert(
      fc.property(
        fc.array(held, { minLength: 14, maxLength: 14 }),
        fc.array(fc.tuple(fc.constantFrom("home", "one", "post"), anchor), { maxLength: 8 }),
        fc.nat(13),
        fc.oneof(anchor, fc.constant("Not one")),
        (elements, links, index, next) => {
          const two = (place: (typeof names)[number]) =>
            [0, 1].map((n) => {
              const { anchor: own, hidden } = elements[names.indexOf(place) * 2 + n] ?? {};
              return section(`${place}-${n}`, own, hidden ? { hidden } : {});
            });
          const base = siteOf({
            home: two("home"),
            one: [...two("one"), copy("c1"), copy("c2", "2")],
            post: [...two("post"), copy("c3")],
            header: two("header"),
            footer: two("footer"),
            before: two("before"),
            shared: section("shared-root", undefined, { content: two("shared") }),
            links: section("links"),
          });
          const pages = { home: base.homePageId, one: ONE, post: POST } as Record<string, PageId>;
          base.layout.footer.push(
            ...links.map(([page, to], n) =>
              testNode("Button", `b${n}`, { link: link(pages[page] ?? ONE, to) }),
            ),
          );
          const place = names[Math.floor(index / 2)] ?? "one";
          const kept = place === "home" ? base.homePageId : on[place];
          const element = { on: kept, nodeId: `${place}-${index % 2}` };
          const taken = anchorTaken(base, element, next);

          const { done, after } = changed(base, element, next);

          expect(done).toBe(taken === undefined && next !== "Not one");
          if (!done) {
            expect(after).toEqual(base);
            return;
          }
          expect(anchorAt(after, element)).toBe(next);
          const broken = (site: SiteDoc) => findBrokenLinks(site).map(({ nodeId }) => nodeId);
          expect(broken(base)).toEqual(expect.arrayContaining(broken(after)));
          const now = linkedTo(after);
          for (const [n, before] of linkedTo(base).entries()) {
            if (before.length === 1) expect(now[n]).toEqual(before);
          }
        },
      ),
      {
        numRuns: 300,
        examples: [
          // A shared section given the anchor its other copy on the page has, both linked to.
          tried(
            { [shared]: a },
            [
              ["one", "a"],
              ["one", "a-2"],
            ],
            shared,
            "a-2",
          ),
          tried({ [shared]: { ...a, anchor: "a-2" } }, [["one", "a-2"]], shared, "a"),
          // The same anchor on another page, on an element set to Don't publish.
          tried({ [one]: a, [home]: { ...a, hidden: true } }, [["home", "a"]], one, "c"),
        ],
      },
    );
  });
});

describe("anchorTaken (F-ED-11, #3225)", () => {
  const places = {
    page: ONE,
    header: "header",
    footer: "footer",
    shared: SHARED,
    design: BLOG,
    post: POST,
    "other post": "post2" as PageId,
  } as const;
  type Place = keyof typeof places;

  /** Two elements in every place, each page with a copy of the shared section; `taken` has "hours". */
  function siteTakenBy(taken: Place | "nothing"): SiteDoc {
    const two = (place: Place) => [
      section(`${place}-1`, place === taken ? "hours" : undefined),
      section(`${place}-2`),
    ];
    const site = siteOf({
      one: [...two("page"), copy("c1")],
      post: [...two("post"), copy("c2")],
      header: two("header"),
      footer: two("footer"),
      before: two("design"),
      shared: section("root", undefined, { content: two("shared") }),
    });
    const post = site.pages[POST];
    if (post === undefined) throw new Error("no post");
    const id = places["other post"];
    site.pages[id] = {
      ...post,
      id,
      slug: id,
      doc: { root: { props: {} }, content: two("other post") },
    };
    site.pageOrder.push(id);
    return site;
  }

  /** What would be shown on one page with an element of each place. */
  const TOGETHER: Record<Place, readonly Place[]> = {
    page: ["page", "header", "footer", "shared"],
    header: ["header", "page", "footer", "shared", "design", "post", "other post"],
    footer: ["footer", "page", "header", "shared", "design", "post", "other post"],
    shared: ["shared", "page", "header", "footer", "design", "post"],
    post: ["post", "header", "footer", "shared", "design"],
    design: ["design", "post", "other post", "header", "footer", "shared"],
    "other post": ["other post", "header", "footer", "design"],
  };
  const pairs = (Object.keys(places) as Place[]).flatMap((place) =>
    (Object.keys(places) as Place[]).map((by) => ({
      place,
      by,
      clash: TOGETHER[place].includes(by),
    })),
  );

  it.each(pairs)("$place, with an anchor of $by: $clash", ({ place, by, clash }) => {
    const site = siteTakenBy(by);
    const element = { on: places[place], nodeId: `${place}-2` };

    expect(anchorTaken(siteTakenBy("nothing"), element, "hours")).toBeUndefined();
    expect(anchorTaken(site, element, "hours")?.on).toBe(clash ? places[by] : undefined);
    expect(changed(site, element, "hours").done).toBe(!clash);
  });

  it("never takes an element's own anchor from it", () => {
    for (const place of Object.keys(places) as Place[]) {
      const element = { on: places[place], nodeId: `${place}-1` };
      expect(anchorTaken(siteTakenBy(place), element, "hours")).toBeUndefined();
    }
  });

  it("counts an anchor of an element set to Don't publish", () => {
    const site = siteOf({ one: [section("a", "hours", { hidden: true }), section("b")] });
    expect(anchorTaken(site, { on: ONE, nodeId: "b" }, "hours")).toEqual({ on: ONE, pageId: ONE });
  });

  it("says a page that shows both, the one asked for first if it does", () => {
    const element = { on: "header" as const, nodeId: "header-2" };
    const site = siteTakenBy("design");
    const clash = (first?: PageId): AnchorClash | undefined =>
      anchorTaken(site, element, "hours", first);

    expect(clash()).toEqual({ on: BLOG, pageId: POST });
    expect(clash(places["other post"])).toEqual({ on: BLOG, pageId: places["other post"] });
    expect(clash(ONE)).toEqual({ on: BLOG, pageId: POST });
  });

  it("knows what each copy of a shared section would show", () => {
    const site = siteOf({
      one: [copy("c1"), copy("c2", "2"), section("x", "team"), section("y", "menu-2")],
      shared: section("root", "hours", { content: [section("t"), section("u", "title-2")] }),
    });
    const free = (nodeId: string, anchor: string) =>
      anchorTaken(site, { on: SHARED, nodeId }, anchor) === undefined;

    // Its own, the page's, and the second copy's, which the first would show as it is.
    for (const anchor of ["hours", "hours-2", "team", "menu-2"])
      expect(free("t", anchor)).toBe(false);
    // The second copy would show these as `menu-2` and `title-2`.
    for (const anchor of ["menu", "title"]) expect(free("t", anchor)).toBe(false);
    expect(free("t", "welcome")).toBe(true);
    expect(free("root", "hours")).toBe(true);
  });

  it("refuses a long anchor that two copies on a page would shorten to the same one", () => {
    const site = siteOf({ one: [copy("c1"), copy("c2", "2")], shared: section("root") });
    const element = { on: SHARED, nodeId: "root" };
    const alike = `${"a".repeat(62)}-2`;

    expect(anchorTaken(site, element, alike)).toEqual({ on: SHARED, pageId: ONE });
    expect(anchorTaken(site, element, "a".repeat(64))).toBeUndefined();
  });

  it("knows a shared section's own anchors, and a design's, on no page", () => {
    const site = siteOf({
      shared: section("root", "hours", { content: [section("t")] }),
      before: [section("a", "hours"), section("b")],
    });
    delete (site.pages as Record<string, unknown>)[POST];
    site.pageOrder.splice(site.pageOrder.indexOf(POST), 1);

    expect(anchorTaken(site, { on: SHARED, nodeId: "t" }, "hours")).toEqual({ on: SHARED });
    expect(anchorTaken(site, { on: BLOG, nodeId: "b" }, "hours")).toEqual({ on: BLOG });
  });
});
