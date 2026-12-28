import { describe, expect, it } from "vitest";
import { eachLink, findBrokenLinks, findUnpublishedLinks } from "./broken-links.js";
import type { NodeDoc } from "./documents.js";
import type { CollectionId, MediaId, PageId, SharedSectionId } from "./ids.js";
import { SHARED_COPY_TYPE } from "./shared-sections.js";
import type { SiteDoc } from "./site-doc.js";
import { testHash, testNode, testSite } from "./testing.js";

const ABOUT = "page-about" as PageId;

/** A site with an About page holding an "opening-times" section, and `home` on its home page. */
function site(home: NodeDoc[], header: NodeDoc[] = []): SiteDoc {
  const base = testSite(home, { layout: { header, footer: [] } });
  const homePage = base.pages[base.homePageId];
  if (homePage === undefined) throw new Error("no home page");
  return {
    ...base,
    pages: {
      ...base.pages,
      [ABOUT]: {
        ...homePage,
        id: ABOUT,
        slug: "about",
        title: "About",
        doc: {
          root: { props: {} },
          content: [
            {
              type: "Section",
              props: { id: "times", advanced: { anchorId: "opening-times" }, content: [] },
            },
          ],
        },
      },
    },
    pageOrder: [...base.pageOrder, ABOUT],
  };
}

const button = (id: string, link: unknown): NodeDoc => testNode("Hero", id, { buttonLink: link });

describe("findBrokenLinks (F-ED-18)", () => {
  it("finds no problem with links to existing pages and sections", () => {
    expect(
      findBrokenLinks(
        site([
          button("a", { kind: "page", pageId: ABOUT }),
          button("b", { kind: "page", pageId: ABOUT, anchor: "opening-times" }),
          button("c", { kind: "url", href: "https://example.com" }),
        ]),
      ),
    ).toEqual([]);
  });

  it("finds sections in copies of shared sections, by each copy's anchor (F-ED-23)", () => {
    const HOURS = "shared-hours" as SharedSectionId;
    const withCopies = site([
      button("first", { kind: "page", pageId: ABOUT, anchor: "hours" }),
      button("second", { kind: "page", pageId: ABOUT, anchor: "hours-2" }),
      button("third", { kind: "page", pageId: ABOUT, anchor: "hours-3" }),
    ]);
    withCopies.sharedSections = {
      [HOURS]: {
        id: HOURS,
        name: "Opening hours",
        section: {
          type: "Section",
          props: {
            id: "s",
            advanced: { anchorId: "hours" },
            content: [button("inside", { kind: "page", pageId: "page-gone" })],
          },
        },
      },
    };
    withCopies.pages[ABOUT]?.doc.content.push(
      { type: SHARED_COPY_TYPE, props: { id: "c1", sharedSectionId: HOURS } },
      { type: SHARED_COPY_TYPE, props: { id: "c2", sharedSectionId: HOURS, anchorSuffix: "2" } },
    );

    expect(findBrokenLinks(withCopies)).toEqual([
      { on: withCopies.homePageId, nodeId: "third", pageId: ABOUT, anchor: "hours-3" },
      // A link inside the shared section is on every page with a copy: named by the section.
      { on: HOURS, nodeId: "inside", pageId: "page-gone" },
    ]);
  });

  it("keeps a link to a section valid when the section is renamed in Layers", () => {
    const renamed = site([button("b", { kind: "page", pageId: ABOUT, anchor: "opening-times" })]);
    const section = renamed.pages[ABOUT]?.doc.content[0];
    if (section === undefined) throw new Error("no section");
    // Renaming sets the layer's name; the anchor links use stays as it is.
    section.props.layerName = "Hours";

    expect(findBrokenLinks(renamed)).toEqual([]);
  });

  it("flags links to a deleted page or a section that's gone, naming their element", () => {
    const home = site([
      button("gone", { kind: "page", pageId: "page-gone" }),
      {
        type: "Section",
        props: {
          id: "s",
          content: [button("inner", { kind: "page", pageId: ABOUT, anchor: "prices" })],
        },
      },
    ]);

    expect(findBrokenLinks(home)).toEqual([
      { on: home.homePageId, nodeId: "gone", pageId: "page-gone" },
      { on: home.homePageId, nodeId: "inner", pageId: ABOUT, anchor: "prices" },
    ]);
  });

  it("checks the links in rich text too (F-ED-3)", () => {
    const text: NodeDoc = {
      type: "Text",
      props: {
        id: "t",
        text:
          '<p><a href="webforge:page/page-about#opening-times">Hours</a> ' +
          '<a href="webforge:page/page-gone">Old</a> ' +
          '<a href="webforge:page/page-about#prices">Prices</a></p>',
      },
    };
    const home = site([text]);

    expect(findBrokenLinks(home)).toEqual([
      { on: home.homePageId, nodeId: "t", pageId: "page-gone" },
      { on: home.homePageId, nodeId: "t", pageId: ABOUT, anchor: "prices" },
    ]);
  });

  it("checks the menu's page and section items, in dropdowns too", () => {
    const withMenu = site([]);
    withMenu.menu = {
      follows: "custom",
      items: [
        { id: "m1" as never, kind: "page", pageId: "page-gone" as PageId, hidden: false },
        {
          id: "m2" as never,
          kind: "group",
          label: "More",
          hidden: false,
          children: [
            {
              id: "m3" as never,
              kind: "section",
              label: "Prices",
              hidden: false,
              link: { kind: "page", pageId: ABOUT, anchor: "prices" },
            },
          ],
        },
      ],
    };

    expect(findBrokenLinks(withMenu)).toEqual([
      { on: "menu", nodeId: "m1", pageId: "page-gone" },
      { on: "menu", nodeId: "m3", pageId: ABOUT, anchor: "prices" },
    ]);
  });

  it("counts the Header's anchors on every page, and checks the Header's own links", () => {
    const withHeader = site(
      [button("a", { kind: "page", pageId: ABOUT, anchor: "top" })],
      [
        {
          type: "Header",
          props: {
            id: "h",
            advanced: { anchorId: "top" },
            items: [{ kind: "page", pageId: "page-gone" }],
          },
        },
      ],
    );

    expect(findBrokenLinks(withHeader)).toEqual([
      { on: "header", nodeId: "h", pageId: "page-gone" },
    ]);
  });

  it("finds links to documents deleted from Media, in link fields and rich text (1.28)", () => {
    const doc = site([
      { type: "Hero", props: { id: "hero", buttonLink: { kind: "file", mediaId: "gone" } } },
      {
        type: "Text",
        props: {
          id: "text",
          text: '<p><a href="webforge:file/kept">a</a> <a href="webforge:file/lost">b</a></p>',
        },
      },
    ]);
    doc.media["kept" as MediaId] = {
      id: "kept" as MediaId,
      hash: testHash(),
      name: "kept",
      fileName: "kept.pdf",
      kind: "file",
      mimeType: "application/pdf",
    };

    expect(findBrokenLinks(doc)).toEqual([
      { on: doc.homePageId, nodeId: "hero", mediaId: "gone" },
      { on: doc.homePageId, nodeId: "text", mediaId: "lost" },
    ]);
  });

  it("finds a post's sections in its Blog's design, and names a link in the design by the Blog (#936)", () => {
    const BLOG = "blog" as CollectionId;
    const POST = "page-post" as PageId;
    const doc = site([
      button("to-design", { kind: "page", pageId: POST, anchor: "comments" }),
      button("to-about", { kind: "page", pageId: ABOUT, anchor: "comments" }),
    ]);
    const about = doc.pages[ABOUT];
    if (about === undefined) throw new Error("no About page");
    doc.collections[BLOG] = {
      id: BLOG,
      preset: "blog",
      name: "Blog",
      folder: "blog",
      fields: [],
      design: {
        before: [],
        after: [
          {
            type: "Section",
            props: {
              id: "comments",
              advanced: { anchorId: "comments" },
              content: [button("in-design", { kind: "page", pageId: "page-gone" })],
            },
          },
        ],
      },
    };
    doc.pages[POST] = { ...about, id: POST, slug: "post", folder: "blog", collection: BLOG };
    doc.pageOrder.push(POST);

    expect(findBrokenLinks(doc)).toEqual([
      // About isn't a post: the design isn't drawn on it.
      { on: doc.homePageId, nodeId: "to-about", pageId: ABOUT, anchor: "comments" },
      { on: BLOG, nodeId: "in-design", pageId: "page-gone" },
    ]);
  });

  it("leaves out hidden elements' links when asked, as the export leaves them out (3.6)", () => {
    const gone = { kind: "page", pageId: "page-gone" };
    const doc = site([
      button("shown", gone),
      { type: "Section", props: { id: "hidden", hidden: true, content: [button("inside", gone)] } },
    ]);

    expect(findBrokenLinks(doc).map((link) => link.nodeId)).toEqual(["shown", "inside"]);
    expect(findBrokenLinks(doc, { skipHidden: true }).map((link) => link.nodeId)).toEqual([
      "shown",
    ]);
  });
});

describe("findUnpublishedLinks (#2872)", () => {
  const HOURS = "hours" as SharedSectionId;
  const toTimes = { kind: "page", pageId: ABOUT, anchor: "times" };
  const anchored = (id: string, more: object = {}, anchorId = "times") =>
    testNode("Section", id, { advanced: { anchorId }, content: [], ...more });
  /** A site whose home page has `home`, and whose About page has `about`. */
  const withAbout = (about: NodeDoc[], home: NodeDoc[] = [button("link", toTimes)]): SiteDoc => {
    const doc = site(home);
    const page = doc.pages[ABOUT];
    if (page !== undefined) {
      doc.pages[ABOUT] = { ...page, doc: { ...page.doc, content: about } };
    }
    return doc;
  };
  const hiddenOf = (doc: SiteDoc) => findUnpublishedLinks(doc).map((link) => link.hidden);

  it("finds a link to a section set to Don't publish, which isn't a broken one", () => {
    const doc = withAbout([anchored("times", { hidden: true })]);

    expect(findUnpublishedLinks(doc)).toEqual([
      {
        on: doc.homePageId,
        nodeId: "link",
        at: "buttonLink#0",
        pageId: ABOUT,
        anchor: "times",
        hidden: { on: ABOUT, nodeId: "times" },
      },
    ]);
    expect(findBrokenLinks(doc)).toEqual([]);
  });

  it("finds none to a section that is published, nor to one that's gone", () => {
    expect(findUnpublishedLinks(withAbout([anchored("times")]))).toEqual([]);
    expect(findUnpublishedLinks(withAbout([]))).toEqual([]);
    // A published element has the anchor too, so the link works.
    const both = [anchored("off", { hidden: true }), anchored("on")];
    expect(findUnpublishedLinks(withAbout(both))).toEqual([]);
  });

  it("names the outermost element set to Don't publish, for one inside it", () => {
    const inner = anchored("inner", { hidden: true });
    const outer = anchored("outer", { hidden: true, content: [inner] }, "outer");

    expect(hiddenOf(withAbout([outer]))).toEqual([{ on: ABOUT, nodeId: "outer" }]);
  });

  it("leaves out a link that is itself in something hidden, or a hidden menu item's", () => {
    const about = [anchored("times", { hidden: true })];
    const inHidden = anchored("s", { hidden: true, content: [button("link", toTimes)] }, "s");
    const doc = withAbout(about, [inHidden]);
    const item = (id: string, hidden: boolean) =>
      ({ id, kind: "section", label: id, link: toTimes, hidden }) as never;
    const group = {
      id: "g",
      kind: "group",
      label: "More",
      hidden: true,
      children: [item("c", false)],
    };
    doc.menu = { follows: "custom", items: [item("on", false), item("off", true), group as never] };

    expect(findUnpublishedLinks(doc).map(({ on, nodeId }) => [on, nodeId])).toEqual([
      ["menu", "on"],
    ]);
  });

  it("tells two links alike in one element apart, by where each is", () => {
    const html = `<p><a href="webforge:page/${ABOUT}#times">A</a> <a href="webforge:page/${ABOUT}#times">B</a></p>`;
    const doc = withAbout(
      [anchored("times", { hidden: true })],
      [testNode("Text", "t", { text: html, items: [{ link: toTimes }] })],
    );

    expect(findUnpublishedLinks(doc).map((link) => link.at)).toEqual([
      "text#0",
      "text#1",
      "items#0",
    ]);
  });

  it("goes by the page linked to, for a shared section hidden on one page only", () => {
    const copy = (id: string, more: object = {}) =>
      testNode(SHARED_COPY_TYPE, id, { sharedSectionId: HOURS, ...more });
    const shared = (doc: SiteDoc, section = anchored("s")): SiteDoc => ({
      ...doc,
      sharedSections: { [HOURS]: { id: HOURS, name: "Hours", section } },
    });
    const toHome = (doc: SiteDoc) => ({ ...toTimes, pageId: doc.homePageId });
    const base = withAbout([]);
    const links = [copy("shown"), button("link", toTimes), button("home", toHome(base))];

    expect(findUnpublishedLinks(shared(withAbout([copy("off", { hidden: true })], links)))).toEqual(
      [expect.objectContaining({ nodeId: "link", hidden: { on: ABOUT, nodeId: "off" } })],
    );
    // Hidden in the shared section itself: kept there, by its own id.
    const inside = anchored("s", { content: [anchored("in", { hidden: true })] }, "s");
    expect(hiddenOf(shared(withAbout([copy("c")]), inside))).toEqual([{ on: HOURS, nodeId: "in" }]);
  });

  it("counts the Footer's sections as on every page", () => {
    const doc = withAbout([]);
    doc.layout.footer = [anchored("foot", { hidden: true })];

    expect(hiddenOf(doc)).toEqual([{ on: "footer", nodeId: "foot" }]);
  });
});

describe("links in a list's items (#2942)", () => {
  const gone = { kind: "page", pageId: "page-gone" };
  it("have no id for an item with one an earlier item has: it would find the earlier", () => {
    const found = findBrokenLinks(
      site([
        team([
          { id: "a", more: gone },
          { id: "a", more: gone },
        ]),
      ]),
    );
    expect(found.map(({ item }) => item?.id)).toEqual(["a", undefined]);
  });

  const team = (members: readonly unknown[]) => testNode("custom:team", "team", { members });

  it("are told apart by their item, its field and which of its links they are", () => {
    const bio = `<p><a href="webforge:page/page-gone">One</a> <a href="webforge:page/page-gone">two</a></p>`;
    const found: unknown[] = [];
    eachLink(
      site([
        team([
          { id: "a", more: gone },
          { bio, more: gone },
        ]),
      ]),
      (...args) => {
        if (args[0] !== "menu") found.push(args.slice(3));
      },
    );
    expect(found).toEqual([
      ["members#0", { list: "members", index: 0, id: "a", field: "more", nth: 0 }],
      ["members#1", { list: "members", index: 1, id: undefined, field: "bio", nth: 0 }],
      ["members#2", { list: "members", index: 1, id: undefined, field: "bio", nth: 1 }],
      ["members#3", { list: "members", index: 1, id: undefined, field: "more", nth: 0 }],
    ]);
  });

  it("are found where the item's own fields read as a link's do", () => {
    // An item whose fields are called what a link's parts are isn't a link itself.
    const item = { id: "a", kind: "page", pageId: "page-gone", mediaId: "x", more: gone };
    expect(findBrokenLinks(site([team([item])]))).toMatchObject([
      { nodeId: "team", item: { field: "more" } },
    ]);
  });

  it("say so in a broken link and in one to an unpublished section, and no other link does", () => {
    const [own, inItem] = findBrokenLinks(
      site([button("hero", gone), team([{ id: "a", more: gone }])]),
    );
    expect(own).not.toHaveProperty("item");
    expect(inItem?.item).toMatchObject({ list: "members", id: "a", field: "more" });

    const times = { kind: "page", pageId: ABOUT, anchor: "opening-times" };
    const hidden = site([button("hero", times), team([{ id: "a", more: times }])]);
    const section = hidden.pages[ABOUT]?.doc.content[0];
    if (section !== undefined) section.props.hidden = true;
    expect(findUnpublishedLinks(hidden).map((link) => link.item?.id)).toEqual([undefined, "a"]);
  });
});
