import { describe, expect, it } from "vitest";
import type { NodeDoc } from "./documents.js";
import type { CollectionId, PageId, SharedSectionId } from "./ids.js";
import { SHARED_COPY_TYPE } from "./shared-sections.js";
import type { SiteDoc } from "./site-doc.js";
import {
  designAt,
  eachElement,
  elementAt,
  elementsAt,
  leftOutRoots,
  mapSiteElements,
  nodesDownTo,
  pageElements,
  pageWithCopy,
  unpublishedRoots,
} from "./site-elements.js";
import { testNode, testSite } from "./testing.js";

const HOURS = "shared-hours" as SharedSectionId;
const BLOG = "blog" as CollectionId;

const node = (id: string, props: Record<string, unknown> = {}): NodeDoc =>
  testNode("Section", id, props);

/** A site with an element in each place, a hidden one, and elements in slots. */
function site() {
  const base = testSite(
    [
      node("outer", {
        content: [node("inner"), node("hidden", { hidden: true, content: [node("under")] })],
      }),
    ],
    { layout: { header: [node("header")], footer: [node("footer")] } },
  );
  return {
    ...base,
    sharedSections: { [HOURS]: { id: HOURS, name: "Hours", section: node("shared") } },
    collections: {
      [BLOG]: {
        id: BLOG,
        preset: "blog" as const,
        name: "Blog",
        folder: "blog",
        fields: [],
        design: {
          before: [node("design-top", { content: [node("design-title")] })],
          after: [node("design-bottom")],
        },
      },
    },
  };
}

describe("nodesDownTo (#3026)", () => {
  it("is an element after those that hold it, from the top, wherever it's kept", () => {
    const doc = site();
    const ids = (on: Parameters<typeof nodesDownTo>[1], id: string) =>
      nodesDownTo(doc, on, id).map(({ props }) => props.id);
    expect(ids(doc.homePageId, "under")).toEqual(["outer", "hidden", "under"]);
    expect(ids(BLOG, "design-title")).toEqual(["design-top", "design-title"]);
    expect(ids("footer", "footer")).toEqual(["footer"]);
    expect(ids(HOURS, "outer")).toEqual([]);
  });
});

describe("pageElements (#3026)", () => {
  it("is what a page draws: its design round its own, and a shared section for each copy shown", () => {
    const doc = site();
    const home = doc.pages[doc.homePageId];
    if (home === undefined) throw new Error("No home page");
    const copy = (id: string, props: Record<string, unknown> = {}) =>
      testNode(SHARED_COPY_TYPE, id, { sharedSectionId: HOURS, ...props });
    home.doc.content.push(
      copy("copy"),
      copy("off", { hidden: true }),
      copy("gone", { sharedSectionId: "none" }),
    );
    const ids = () => pageElements(doc, doc.homePageId).map(({ props }) => props.id);
    expect(ids()).toEqual(["outer", "shared"]);
    home.collection = BLOG;
    expect(ids()).toEqual(["design-top", "outer", "shared", "design-bottom"]);
    expect(pageElements(doc, "none" as PageId)).toEqual([]);
  });
});

describe("eachElement", () => {
  it("visits the Header, the Footer, each page, each shared section and each design once, slots after their element", () => {
    const visited: string[] = [];
    const doc = site();
    eachElement(doc, (each, on) => visited.push(`${on}:${each.props.id}`));

    const home = doc.homePageId;
    expect(visited).toEqual([
      "header:header",
      "footer:footer",
      `${home}:outer`,
      `${home}:inner`,
      `${home}:hidden`,
      `${home}:under`,
      `${HOURS}:shared`,
      // The Blog's design once (#936), not once for each post: above each post, then below.
      `${BLOG}:design-top`,
      `${BLOG}:design-title`,
      `${BLOG}:design-bottom`,
    ]);
  });

  it("leaves out hidden elements and what they hold, as the export does, when asked", () => {
    const visited: string[] = [];
    eachElement(site(), (each) => visited.push(each.props.id), { skipHidden: true });

    expect(visited).toEqual([
      "header",
      "footer",
      "outer",
      "inner",
      "shared",
      "design-top",
      "design-title",
      "design-bottom",
    ]);
  });
});

describe("elementsAt (#936)", () => {
  it("gives the top-level elements kept at each place, and none at a place there isn't", () => {
    const doc = site();
    const ids = (on: string) => elementsAt(doc, on).map((each) => each.props.id);

    expect(ids("header")).toEqual(["header"]);
    expect(ids("footer")).toEqual(["footer"]);
    expect(ids(doc.homePageId)).toEqual(["outer"]);
    expect(ids(HOURS)).toEqual(["shared"]);
    expect(ids(BLOG)).toEqual(["design-top", "design-bottom"]);
    expect(ids("constructor")).toEqual([]);
    expect(designAt(doc, BLOG)?.name).toBe("Blog");
    expect(designAt(doc, HOURS)).toBeUndefined();
  });

  it("finds an element kept at a place, at any depth, and none elsewhere (#1991)", () => {
    const doc = site();
    expect(elementAt(doc, doc.homePageId, "under")?.props.id).toBe("under");
    expect(elementAt(doc, BLOG, "design-title")?.props.id).toBe("design-title");
    expect(elementAt(doc, "header", "header")?.props.id).toBe("header");
    expect(elementAt(doc, "header", "inner")).toBeUndefined();
    expect(elementAt(doc, "constructor", "inner")).toBeUndefined();
  });
});

describe("pageWithCopy (#988)", () => {
  it("finds a page with a copy of the shared section: the shown page first, then in order", () => {
    const base = site();
    const copy = (id: string): NodeDoc => ({
      type: "SharedSectionCopy",
      props: { id, sharedSectionId: HOURS },
    });
    const [home, notFound] = base.pageOrder;
    if (home === undefined || notFound === undefined) throw new Error("No pages");
    const homePage = base.pages[home];
    const notFoundPage = base.pages[notFound];
    if (homePage === undefined || notFoundPage === undefined) throw new Error("No pages");
    homePage.doc.content.push(copy("on-home"));
    notFoundPage.doc.content.push(copy("on-not-found"));

    expect(pageWithCopy(base, HOURS, notFound)).toEqual({
      pageId: notFound,
      copyId: "on-not-found",
    });
    expect(pageWithCopy(base, HOURS, home)).toEqual({ pageId: home, copyId: "on-home" });
    expect(pageWithCopy(base, "other", home)).toBeUndefined();
  });
});

describe("leftOutRoots (#2937)", () => {
  /** An element a build leaves out, as far as these tests go. */
  const gone = (id: string, props: Record<string, unknown> = {}): NodeDoc => ({
    type: "Gone",
    props: { id, ...props },
  });
  const ids = (doc: SiteDoc) =>
    leftOutRoots(doc, ({ type }) => type === "Gone" || type === "SharedSectionCopy").map(
      ({ node: each, on }) => `${on}:${each.props.id}`,
    );

  it("lists the outermost of each once, and none in an element set to Don't Publish", () => {
    const doc = site();
    const home = doc.pages[doc.homePageId];
    const shared = doc.sharedSections[HOURS];
    if (home === undefined || shared === undefined) throw new Error("no home page");
    const copy = (id: string) => ({
      type: "SharedSectionCopy",
      props: { id, sharedSectionId: HOURS },
    });
    doc.layout.header.push(gone("header-gone"));
    shared.section = node("shared", { content: [gone("shared-gone")] });
    home.doc.content.push(
      gone("outer", { content: [gone("inner")] }),
      gone("hidden-gone", { hidden: true }),
      node("off", { hidden: true, content: [gone("in-hidden")] }),
      node("shown", { content: [gone("in-shown")] }),
      // On the page twice: its section is one, and a copy is never left out itself.
      copy("one"),
      copy("two"),
    );
    expect(ids(doc)).toEqual([
      "header:header-gone",
      `${home.id}:outer`,
      `${home.id}:in-shown`,
      `${HOURS}:shared-gone`,
    ]);
    // On another page: left out once it's published, and not while it's a draft.
    const id = "other-page" as PageId;
    const withOther = (draft: boolean): SiteDoc => ({
      ...doc,
      pageOrder: [...doc.pageOrder, id],
      pages: {
        ...doc.pages,
        [id]: {
          ...home,
          id,
          settings: { ...home.settings, draft },
          doc: { ...home.doc, content: [gone("on-other")] },
        },
      },
    });
    expect(ids(withOther(false))).toContain("other-page:on-other");
    expect(ids(withOther(true))).not.toContain("other-page:on-other");
  });
});

describe("unpublishedRoots (#1512)", () => {
  const copy = (id: string, props: Record<string, unknown> = {}): NodeDoc => ({
    type: "SharedSectionCopy",
    props: { id, sharedSectionId: HOURS, ...props },
  });

  /** The site above, with elements left out in each place, and a draft page and a Blog post. */
  function leftOut(): SiteDoc {
    const base = site();
    const [home, notFound] = base.pageOrder;
    const homePage = home === undefined ? undefined : base.pages[home];
    const notFoundPage = notFound === undefined ? undefined : base.pages[notFound];
    if (homePage === undefined || notFoundPage === undefined) throw new Error("No pages");
    base.layout.header.push(node("header-off", { hidden: true }));
    base.layout.footer.push(node("footer-off", { hidden: true }));
    // A section left out with an element in it left out too, and one inside a shown section.
    homePage.doc.content.push(
      node("section-off", { hidden: true, content: [node("inside-off", { hidden: true })] }),
      node("shown", { content: [node("list", { items: [node("item-off", { hidden: true })] })] }),
      copy("hours-on-home"),
    );
    notFoundPage.doc.content.push(copy("hours-off", { hidden: true }));
    const shared = base.sharedSections[HOURS];
    if (shared === undefined) throw new Error("No shared section");
    shared.section = node("shared", { content: [node("shared-off", { hidden: true })] });
    const blog = base.collections[BLOG];
    if (blog === undefined) throw new Error("No Blog");
    blog.design.after.push(node("design-off", { hidden: true }));
    const draft = { ...homePage, id: "draft" as typeof homePage.id, kind: "page" as const };
    const post = { ...homePage, id: "post" as typeof homePage.id, kind: "page" as const };
    return {
      ...base,
      pages: {
        ...base.pages,
        [draft.id]: {
          ...draft,
          settings: { ...draft.settings, draft: true },
          doc: { root: { props: {} }, content: [node("draft-off", { hidden: true })] },
        },
        [post.id]: {
          ...post,
          collection: BLOG,
          settings: { ...post.settings, hideHeader: true },
          doc: { root: { props: {} }, content: [] },
        },
      },
      pageOrder: [...base.pageOrder, draft.id, post.id],
    };
  }

  const ids = (roots: ReturnType<typeof unpublishedRoots>) =>
    roots.map(({ node: each, on }) => `${on}:${each.props.id}`);

  it("lists the outermost of each element left out of the published site, each place once", () => {
    const doc = leftOut();
    const [home, notFound] = doc.pageOrder;
    expect(ids(unpublishedRoots(doc))).toEqual([
      "header:header-off",
      "footer:footer-off",
      `${home}:hidden`,
      `${home}:section-off`,
      `${home}:item-off`,
      `${notFound}:hours-off`,
      `${HOURS}:shared-off`,
      `${BLOG}:design-off`,
    ]);
  });

  it("leaves out a draft's elements, a shared section no page shows, and a design with no post", () => {
    const doc = leftOut();
    const [home, notFound] = doc.pageOrder;
    const kept = [home, notFound].flatMap((id) => (id === undefined ? [] : [id]));
    const pages: typeof doc.pages = {};
    for (const id of kept) {
      const entry = doc.pages[id];
      if (entry !== undefined) pages[id] = entry;
    }
    const unshown = { ...doc, pages, pageOrder: kept };
    const homePage = home === undefined ? undefined : unshown.pages[home];
    if (homePage === undefined) throw new Error("No home page");
    homePage.doc.content = homePage.doc.content.filter((each) => each.props.id !== "hours-on-home");
    expect(ids(unpublishedRoots(unshown))).not.toContain(`${HOURS}:shared-off`);
    expect(ids(unpublishedRoots(unshown))).not.toContain(`${BLOG}:design-off`);
    expect(ids(unpublishedRoots(doc))).not.toContain("draft:draft-off");
  });

  it("counts the Header and the Footer only while a published page shows them", () => {
    const doc = leftOut();
    // Every published page hides the Header, and all but a draft the Footer.
    const pages: typeof doc.pages = {};
    for (const [id, entry] of Object.entries(doc.pages)) {
      if (entry === undefined) continue;
      const draft = entry.settings.draft === true;
      pages[id as keyof typeof pages] = {
        ...entry,
        settings: { ...entry.settings, hideHeader: true, hideFooter: !draft },
      };
    }
    const found = ids(unpublishedRoots({ ...doc, pages }));
    expect(found).not.toContain("header:header-off");
    expect(found).not.toContain("footer:footer-off");
    expect(found).toContain(`${BLOG}:design-off`);
  });

  it("lists what one page leaves out, in the order it's drawn, with the Header and Footer it shows", () => {
    const doc = leftOut();
    const [home, notFound] = doc.pageOrder;
    if (home === undefined || notFound === undefined) throw new Error("No pages");
    expect(ids(unpublishedRoots(doc, { page: home }))).toEqual([
      "header:header-off",
      `${home}:hidden`,
      `${home}:section-off`,
      `${home}:item-off`,
      `${HOURS}:shared-off`,
      "footer:footer-off",
    ]);
    // A copy left out counts as itself, not what's in it.
    expect(ids(unpublishedRoots(doc, { page: notFound }))).toEqual([
      "header:header-off",
      `${notFound}:hours-off`,
      "footer:footer-off",
    ]);
    // A post hides the Header here, and has its design's around its content.
    expect(ids(unpublishedRoots(doc, { page: "post" as typeof home }))).toEqual([
      `${BLOG}:design-off`,
      "footer:footer-off",
    ]);
    // A draft's own, as Preview shows a draft.
    expect(ids(unpublishedRoots(doc, { page: "draft" as typeof home }))).toContain(
      "draft:draft-off",
    );
    expect(unpublishedRoots(doc, { page: "missing" as typeof home })).toEqual([]);
  });
});

describe("mapSiteElements (C1)", () => {
  /** Every element's id, in every place, as {@link eachElement} visits them. */
  const ids = (doc: SiteDoc) => {
    const found: string[] = [];
    eachElement(doc, (element) => found.push(element.props.id));
    return found;
  };
  /** `site()` with a copy of its shared section on the home page. */
  const withCopy = (): SiteDoc => {
    const base = site();
    const home = base.pages[base.homePageId];
    if (home === undefined) throw new Error("No home page");
    const copy = { type: SHARED_COPY_TYPE, props: { id: "copy", sharedSectionId: HOURS } };
    return {
      ...base,
      pages: {
        ...base.pages,
        [home.id]: { ...home, doc: { ...home.doc, content: [...home.doc.content, copy] } },
      },
    };
  };

  it("is the site itself when nothing changes", () => {
    const doc = withCopy();
    expect(mapSiteElements(doc, (element) => element)).toBe(doc);
  });

  it("leaves elements out everywhere, a shared section with every copy of it, keeping the rest", () => {
    const doc = withCopy();
    const out = new Set(["inner", "under", "header", "design-title", "shared"]);
    const after = mapSiteElements(doc, (element) =>
      out.has(element.props.id) ? undefined : element,
    );

    expect(ids(after)).toEqual(["footer", "outer", "hidden", "design-top", "design-bottom"]);
    expect(after.sharedSections).toEqual({});
    expect(JSON.stringify(after.pages)).not.toContain('"copy"');
    // What didn't change is the stored object still; the original is untouched.
    expect(after.layout.footer).toBe(doc.layout.footer);
    expect(after.collections[BLOG]?.design.after).toBe(doc.collections[BLOG]?.design.after);
    expect(ids(doc)).toContain("shared");
  });

  it("changes an element in a slot, and what holds it, only", () => {
    const doc = withCopy();
    const after = mapSiteElements(doc, (element) =>
      element.props.id === "under"
        ? { ...element, props: { ...element.props, title: "New" } }
        : element,
    );

    const home = after.pages[after.homePageId]?.doc.content;
    expect(JSON.stringify(home)).toContain('"title":"New"');
    expect(after.sharedSections).toBe(doc.sharedSections);
    expect(after.layout.header).toBe(doc.layout.header);
  });
});
