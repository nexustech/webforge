import { t } from "@webforge/i18n";
import {
  type CollectionId,
  copiedNodeId,
  type NodeDoc,
  type PageId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SharedSectionsDoc,
  type SiteDoc,
  type ThemeAnimations,
} from "@webforge/model";
import { type ComponentDef, siteLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { currentPage } from "../editor/editor-session.js";
import { insertBlog } from "../site/index.js";
import { sessionWith } from "../testing/fixtures.js";
import {
  copyLayer,
  hideRefusal,
  keepUnchanged,
  type Layer,
  layerItem,
  layerShown,
  layersOf,
  moveLayer,
  pageLayers,
  renameLayer,
  renameRefusal,
  selectSimilarRefusal,
  setLayerHidden,
  setLayerNote,
  setLayerShown,
  toggleLayerHidden,
} from "./layers.js";

const heading = (id: string, extra: Record<string, unknown> = {}): NodeDoc => ({
  type: "Heading",
  props: { id, text: id, ...extra },
});

/** A page with two Sections, the first holding three elements. */
function setUp() {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const content: NodeDoc[] = [
    {
      type: "Section",
      props: {
        id: "s1",
        content: [heading("a"), heading("b", { layerName: "Hours" }), heading("c")],
      },
    },
    { type: "Section", props: { id: "s2", content: [], hidden: true } },
  ];
  const session = sessionWith({
    ...site,
    pages: { ...site.pages, [home.id]: { ...home, doc: { root: { props: {} }, content } } },
  });
  const ids = (list: readonly NodeDoc[] | undefined) => list?.map((node) => node.props.id);
  const first = () => currentPage(session)?.doc.content[0]?.props.content as NodeDoc[] | undefined;
  const labels = () => session.history.entries().map((entry) => entry.label);
  return { session, first, ids, labels };
}

describe("layersOf (F-ED-12)", () => {
  it("gives sections and their elements, with names and hidden flags", () => {
    const { session } = setUp();

    const layers = layersOf(currentPage(session)?.doc.content ?? [], siteLibrary);

    expect(layers.map(({ id, kind, hidden }) => [id, kind, hidden])).toEqual([
      ["s1", "Section", false],
      ["s2", "Section", true],
    ]);
    expect(layers[0]?.children.map(({ id, name }) => [id, name])).toEqual([
      ["a", undefined],
      ["b", "Hours"],
      ["c", undefined],
    ]);
    expect(layerItem({ kind: "Heading", name: "Hours" })).toBe("“Hours”");
    expect(layerItem({ kind: "Heading", name: undefined })).toBe("Heading");
  });

  it("names a component by its display name, and treats a blank name as none", () => {
    const layers = layersOf(
      [{ type: "Gallery", props: { id: "g", layerName: "  " } }],
      siteLibrary,
    );

    expect(layers).toEqual([
      { id: "g", kind: "Gallery", icon: "images", name: undefined, hidden: false, children: [] },
    ]);
  });

  it("gives each its component's icon, and all of a site's own components one (#1753)", () => {
    const heading = siteLibrary.components.Heading as ComponentDef;
    const own = { ...heading, label: "Opening times", stored: { id: "own", contract: 1 } };
    const library = { components: { ...siteLibrary.components, OpeningTimes: own } };
    const layers = layersOf(
      [
        { type: "Hero", props: { id: "h" } },
        {
          type: "Faq",
          props: { id: "f", items: [{ type: "FaqItem", props: { id: "q" } }] },
        },
        { type: "OpeningTimes", props: { id: "o" } },
      ],
      library,
    );

    expect(layers.map((layer) => layer.icon)).toEqual([
      "layout-template",
      "message-circle-question-mark",
      "puzzle",
    ]);
    expect(layers[1]?.children[0]?.icon).toBe("message-circle");
  });

  it("names a type the list lacks in words, an Object method's name too, with the theme's animations on (#2158)", () => {
    const layers = layersOf(
      [{ type: "constructor", props: { id: "odd" } }],
      siteLibrary,
      {},
      undefined,
      "subtle",
    );

    expect(layers).toEqual([
      {
        id: "odd",
        kind: t("canvas.cantShow.name"),
        icon: "square-dashed",
        name: undefined,
        hidden: false,
        children: [],
      },
    ]);
  });

  it("marks a section or element with an entrance animation as animated (2.12, UX-12)", () => {
    const layers = layersOf(
      [
        {
          type: "Section",
          props: {
            id: "s",
            entrance: "fade",
            content: [
              heading("moves", { entrance: "slideUp" }),
              heading("still", { entrance: "none" }),
            ],
          },
        },
      ],
      siteLibrary,
    );

    expect(layers[0]?.animated).toBe(true);
    expect(layers[0]?.children.map(({ id, animated }) => [id, animated])).toEqual([
      ["moves", true],
      ["still", undefined],
    ]);
  });

  it("doesn't mark a section in a Footer column, which draws no entrance there (#1334)", () => {
    const contact = { type: "ContactDetails", props: { id: "c", entrance: "fade" } };
    const [footer] = layersOf(
      [
        {
          type: "Footer",
          props: {
            id: "footer",
            columns: [{ type: "FooterColumn", props: { id: "column", content: [contact] } }],
          },
        },
      ],
      siteLibrary,
    );

    expect(footer?.children[0]?.children[0]?.animated).toBeUndefined();
    expect(layersOf([contact], siteLibrary)[0]?.animated).toBe(true);
  });

  it("marks a page's own section that follows the theme's Animations, as the export moves it (5.46)", () => {
    const section = (id: string, extra: Record<string, unknown> = {}): NodeDoc => ({
      type: "Section",
      props: { id, content: [], ...extra },
    });
    const nodes: NodeDoc[] = [
      section("unset"),
      section("theme", { entrance: "theme" }),
      section("still", { entrance: "none" }),
      section("own", { entrance: "zoom" }),
      // What a section holds never follows the theme: only its own entrance moves it (5.44).
      section("outer", { content: [section("inner"), heading("h")] }),
      { type: SHARED_COPY_TYPE, props: { id: "copy", sharedSectionId: HOURS } },
    ];
    const shared = {
      [HOURS]: { id: HOURS, name: "Opening hours", section: section("hours") },
    } as SharedSectionsDoc;
    const marked = (animations?: ThemeAnimations) => {
      const layers = layersOf(nodes, siteLibrary, shared, undefined, animations);
      const all = [...layers, ...layers.flatMap((layer) => layer.children)];
      return all.filter((layer) => layer.animated === true).map((layer) => layer.id);
    };
    const copy = copiedNodeId("copy", "hours");

    expect(marked("subtle")).toEqual(["unset", "theme", "own", "outer", copy]);
    expect(marked("lively")).toEqual(["unset", "theme", "own", "outer", copy]);
    // Off, or absent, moves none that doesn't set its own.
    expect(marked("off")).toEqual(["own"]);
    expect(marked()).toEqual(["own"]);
  });

  it("follows the theme in the page's own sections and a design's, never the Header or Footer (5.46)", () => {
    const site = starterSite();
    const moving = { ...site, theme: { ...site.theme, animations: "subtle" as const } };
    const layers = pageLayers(moving, site.homePageId, siteLibrary);
    const own = new Set(site.pages[site.homePageId]?.doc.content.map((node) => node.props.id));
    const regions = layers.filter((layer) => layer.region !== undefined);

    expect(regions.length).toBeGreaterThan(0);
    expect(regions.every((layer) => layer.animated === undefined)).toBe(true);
    // The starter's own sections set no entrance, so each follows the theme.
    expect(own.size).toBeGreaterThan(0);
    expect(layers.filter((layer) => own.has(layer.id)).every((layer) => layer.animated)).toBe(true);
    // With the theme still, none of them moves.
    expect(
      pageLayers(site, site.homePageId, siteLibrary).some(
        (layer) => own.has(layer.id) && layer.animated === true,
      ),
    ).toBe(false);
  });
});

describe("keepUnchanged (#1406)", () => {
  const layer = (id: string, extra: Partial<Layer> = {}): Layer => ({
    id,
    kind: "Heading",
    icon: "letter-h",
    name: undefined,
    hidden: false,
    children: [],
    ...extra,
  });
  const tree = (name?: string) => [
    layer("s1", { kind: "Section", children: [layer("a"), layer("b", { name })] }),
    layer("s2", { kind: "Section", children: [layer("c")] }),
  ];

  it("keeps the whole tree when nothing changed", () => {
    const before = tree();

    expect(keepUnchanged(before, tree())).toBe(before);
  });

  it("keeps the layers that didn't change, and makes new ones of those that did and holding them", () => {
    const before = tree();

    const after = keepUnchanged(before, tree("Hours"));

    expect(after).not.toBe(before);
    expect(after[1]).toBe(before[1]);
    expect(after[0]).not.toBe(before[0]);
    expect(after[0]?.children[0]).toBe(before[0]?.children[0]);
    expect(after[0]?.children[1]?.name).toBe("Hours");
  });

  it("tells apart a field set and one left out, and a layer moved", () => {
    const before = [layer("a"), layer("b")];

    expect(keepUnchanged(before, [layer("a", { note: "Check" }), layer("b")])[0]).not.toBe(
      before[0],
    );
    const moved = keepUnchanged(before, [layer("b"), layer("a")]);
    expect(moved).not.toBe(before);
    expect(moved).toEqual([before[1], before[0]]);
    expect(moved[0]).toBe(before[1]);
  });
});

describe("Layers changes, one undo step each", () => {
  it("selects a moved layer alone, never listing it twice, and undo selects them all again (#262)", () => {
    const { session, labels } = setUp();
    session.selectElements(["a", "b"]);

    moveLayer(session, "b", 0);

    expect(labels()).toEqual(["Moved “Hours”"]);
    expect(session.ui.getState()).toMatchObject({ nodeId: "b", others: [] });
    session.history.undo();
    expect(session.ui.getState()).toMatchObject({ nodeId: "a", others: ["b"] });
  });

  it("moves a layer among its siblings and keeps it selected", () => {
    const { session, first, ids, labels } = setUp();

    moveLayer(session, "a", 2);

    expect(ids(first())).toEqual(["b", "c", "a"]);
    expect(labels()).toEqual(["Moved Heading"]);
    expect(session.ui.getState().nodeId).toBe("a");
    session.history.undo();
    expect(ids(first())).toEqual(["a", "b", "c"]);

    moveLayer(session, "b", 0);
    expect(labels().at(-1)).toBe("Moved “Hours”");
    for (const index of [-1, 3, 0]) moveLayer(session, "b", index);
    moveLayer(session, "missing", 0);
    expect(labels()).toHaveLength(1);
  });

  it("names a layer, and removes the name when it's emptied", () => {
    const { session, first, labels } = setUp();

    renameLayer(session, "a", " Opening times ");
    renameLayer(session, "a", "Opening times");
    expect(first()?.[0]?.props.layerName).toBe("Opening times");
    renameLayer(session, "a", "  ");

    expect(first()?.[0]?.props).not.toHaveProperty("layerName");
    expect(labels()).toEqual([
      "Renamed Heading to “Opening times”",
      "Removed the name of “Opening times”",
    ]);
  });

  it("hides a layer and shows it again, leaving the selection as it is", () => {
    const { session, first, labels } = setUp();
    session.select("a");

    setLayerHidden(session, "b", true);
    setLayerHidden(session, "b", true);
    expect(first()?.[1]?.props.hidden).toBe(true);
    setLayerHidden(session, "b", false);
    setLayerHidden(session, "s2", false);

    expect(first()?.[1]?.props).not.toHaveProperty("hidden");
    expect(labels()).toEqual(["Kept “Hours” off your website", "Showed “Hours”", "Showed Section"]);
    expect(session.ui.getState().nodeId).toBe("a");
    session.history.undo();
    expect(session.ui.getState().nodeId).toBe("a");
  });

  it("toggles a layer between hidden and shown (Mod + /, the chip's Hide)", () => {
    const { session, first, labels } = setUp();

    toggleLayerHidden(session, "a");
    expect(first()?.[0]?.props.hidden).toBe(true);
    toggleLayerHidden(session, "a");
    toggleLayerHidden(session, "s2");
    toggleLayerHidden(session, "gone");

    expect(first()?.[0]?.props).not.toHaveProperty("hidden");
    expect(labels()).toEqual(["Kept Heading off your website", "Showed Heading", "Showed Section"]);
  });

  it("shows a layer, hides it while editing or keeps it off the website, each one step (UX-23)", () => {
    const { session, first, labels } = setUp();
    const props = () => first()?.[0]?.props;
    const shown = () => {
      const layer = layersOf(first() ?? [], siteLibrary)[0];
      return layer === undefined ? undefined : layerShown(layer);
    };

    setLayerShown(session, "a", "editorHidden");
    expect(props()).toMatchObject({ editorHidden: true });
    expect(shown()).toBe("editorHidden");
    setLayerShown(session, "a", "editorHidden");
    setLayerShown(session, "a", "hidden");
    expect(props()).toMatchObject({ hidden: true });
    expect(props()).not.toHaveProperty("editorHidden");
    setLayerShown(session, "a", "editorHidden");
    expect(props()).toMatchObject({ editorHidden: true });
    expect(props()).not.toHaveProperty("hidden");
    setLayerShown(session, "a", "shown");
    expect(props()).not.toHaveProperty("editorHidden");
    expect(shown()).toBe("shown");

    expect(labels()).toEqual([
      "Hid Heading while editing",
      "Kept Heading off your website",
      "Hid Heading while editing",
      "Showed Heading",
    ]);
    session.history.undo();
    expect(props()).toMatchObject({ editorHidden: true });
  });

  it("shows again a layer kept off the website that was also hidden while editing, in one step", () => {
    const { session, first, labels } = setUp();
    session.history.run("Both", (draft) => {
      const node = draft.pages[draft.homePageId]?.doc.content[0];
      const inner = Array.isArray(node?.props.content) ? node.props.content[0] : undefined;
      if (inner !== undefined) Object.assign(inner.props, { hidden: true, editorHidden: true });
    });

    setLayerShown(session, "a", "shown");

    expect(first()?.[0]?.props).not.toHaveProperty("hidden");
    expect(first()?.[0]?.props).not.toHaveProperty("editorHidden");
    expect(labels()).toEqual(["Both", "Showed Heading"]);
  });
});

const HOURS = "shared-hours" as SharedSectionId;

/** A home page with a Section and two linked copies of "Opening hours", one with its own name. */
function withCopies(): SiteDoc {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content = [
    { type: "Section", props: { id: "s1", content: [] } },
    { type: SHARED_COPY_TYPE, props: { id: "c1", sharedSectionId: HOURS } },
    {
      type: SHARED_COPY_TYPE,
      props: { id: "c2", sharedSectionId: HOURS, anchorSuffix: "2", layerName: "Weekend" },
    },
    // A copy of a shared section the site doesn't have shows nothing.
    { type: SHARED_COPY_TYPE, props: { id: "c3", sharedSectionId: "shared-gone" } },
  ];
  return {
    ...site,
    sharedSections: {
      [HOURS]: {
        id: HOURS,
        name: "Opening hours",
        section: {
          type: "Section",
          props: { id: "s", content: [{ type: "Heading", props: { id: "t", text: "Hours" } }] },
        },
      },
    },
  };
}

describe("linked copies in Layers (F-ED-23)", () => {
  it("shows each copy as one layer, by the id the canvas shows its section by, marked", () => {
    const site = withCopies();
    const content = site.pages[site.homePageId]?.doc.content ?? [];

    expect(layersOf(content, siteLibrary, site.sharedSections)).toEqual([
      {
        id: "s1",
        kind: "Section",
        icon: "rectangle-horizontal",
        name: undefined,
        hidden: false,
        children: [],
      },
      {
        id: copiedNodeId("c1", "s"),
        kind: "Section",
        // Its section's own icon, not one for every copy (#1753): the mark says it's shared.
        icon: "rectangle-horizontal",
        name: "Opening hours",
        hidden: false,
        children: [],
        sharedSection: "Opening hours",
      },
      {
        id: copiedNodeId("c2", "s"),
        kind: "Section",
        // Its section's own icon, not one for every copy (#1753): the mark says it's shared.
        icon: "rectangle-horizontal",
        name: "Weekend",
        hidden: false,
        children: [],
        sharedSection: "Opening hours",
      },
    ]);
  });

  it("renames, hides and moves the copy itself, one step each", () => {
    const session = sessionWith(withCopies());
    const content = () => currentPage(session)?.doc.content ?? [];
    const copy = (id: string) => content().find((node) => node.props.id === id)?.props;
    const layer = copiedNodeId("c1", "s");

    // Its shared section's name shows until it has its own.
    renameLayer(session, layer, "Opening hours");
    renameLayer(session, layer, "Weekdays");
    setLayerHidden(session, layer, true);
    moveLayer(session, layer, 0);

    expect(copy("c1")).toMatchObject({ layerName: "Weekdays", hidden: true });
    expect(content().map((node) => node.props.id)).toEqual(["c1", "s1", "c2", "c3"]);
    expect(session.ui.getState().nodeId).toBe(layer);
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "Renamed Section to “Weekdays”",
      "Kept “Weekdays” off your website",
      "Moved “Weekdays”",
    ]);
    // The shared section itself is untouched.
    expect(
      session.history.document.getState().sharedSections[HOURS]?.section.props,
    ).not.toHaveProperty("layerName");
  });
});

describe("a post's Blog design in Layers (#936)", () => {
  const BLOG = "blog" as CollectionId;
  const POST = "post" as PageId;

  /** A session on a post of a Blog whose design's sections hold elements. */
  function onPost() {
    const site = starterSite();
    insertBlog(site, BLOG, POST, "2026-01-05");
    const blog = site.collections[BLOG];
    if (blog === undefined) throw new Error("no Blog");
    blog.design = {
      before: [
        {
          type: "Section",
          props: { id: "top", content: [heading("title"), heading("date")] },
        },
      ],
      after: [{ type: "Section", props: { id: "bottom", content: [heading("back")] } }],
    };
    const session = sessionWith(site, POST);
    const design = () => session.history.document.getState().collections[BLOG]?.design;
    const labels = () => session.history.entries().map((entry) => entry.label);
    return { session, design, labels };
  }

  it("lists the design around the post's own sections, between the Header and Footer, locked", () => {
    const { session } = onPost();
    const site = session.history.document.getState();
    const layers = pageLayers(site, POST, siteLibrary);
    const own = site.pages[POST]?.doc.content.map((node) => node.props.id) ?? [];

    expect(layers.map((layer) => layer.id)).toEqual([
      ...site.layout.header.map((node) => node.props.id),
      "top",
      ...own,
      "bottom",
      ...site.layout.footer.map((node) => node.props.id),
    ]);
    expect(layers.find((layer) => layer.id === "top")).toMatchObject({
      design: "before",
      locked: true,
    });
    expect(layers.find((layer) => layer.id === "bottom")?.design).toBe("after");
    // An ordinary page has none of it.
    expect(
      pageLayers(site, site.homePageId, siteLibrary).some((layer) => layer.design !== undefined),
    ).toBe(false);
  });

  it("says an element of the design is the blog's, where Rename and Leave Off are off (UR-11)", () => {
    const { session } = onPost();
    session.select("title");

    expect(renameRefusal(session)).toBe("Part of the blog's design: rename it in Layers.");
    expect(hideRefusal(session, false)).toBe("Part of the blog's design: leave it off in Layers.");
    expect(selectSimilarRefusal(session)).toBe(
      "Part of the blog's design: select an element of the post to find similar ones.",
    );
  });

  it("renames, hides and notes the design's elements in the Blog, each named by it", () => {
    const { session, design, labels } = onPost();

    renameLayer(session, "title", "Post title");
    setLayerHidden(session, "date", true);
    setLayerNote(session, "back", "Link to the Blog instead");

    const [top] = design()?.before ?? [];
    const inside = (top?.props.content as NodeDoc[] | undefined) ?? [];
    expect(inside.map((node) => [node.props.layerName, node.props.hidden])).toEqual([
      ["Post title", undefined],
      [undefined, true],
    ]);
    const [bottom] = design()?.after ?? [];
    expect((bottom?.props.content as NodeDoc[] | undefined)?.[0]?.props.note).toBe(
      "Link to the Blog instead",
    );
    expect(labels()).toEqual([
      "Renamed Heading to “Post title” in the design of “Blog”",
      "Kept Heading off your website in the design of “Blog”",
      "Added a note to Heading in the design of “Blog”",
    ]);
    session.history.undo();
    expect(
      ((design()?.after[0]?.props.content as NodeDoc[] | undefined) ?? [])[0]?.props.note,
    ).toBeUndefined();
  });

  it("moves an element within the design, never its locked sections, and copies none", () => {
    const { session, design, labels } = onPost();

    moveLayer(session, "top", 1);
    expect(labels()).toEqual([]);
    moveLayer(session, "date", 0);
    const inside = (design()?.before[0]?.props.content as NodeDoc[] | undefined) ?? [];
    expect(inside.map((node) => node.props.id)).toEqual(["date", "title"]);
    expect(labels()).toEqual(["Moved Heading in the design of “Blog”"]);
    expect(copyLayer(session, "title", 0, false)).toBe(
      "Elements of the blog's design can't be copied, as it's the same on every post.",
    );
  });
});

describe("why Rename, Leave Off and Select Similar are off for the shared Header or Footer (UR-11, #1773, #1801)", () => {
  it("names the shared part the element is in, and says what to do instead", () => {
    const { session } = setUp();
    const site = session.history.document.getState();
    const header = site.layout.header[0]?.props.id;
    const footer = site.layout.footer[0]?.props.id;
    if (header === undefined || footer === undefined) throw new Error("no Header or Footer");

    session.select(header);
    expect(renameRefusal(session)).toBe("Part of the shared Header: rename it in Layers.");
    expect(hideRefusal(session, false)).toBe("Part of the shared Header: leave it off in Layers.");
    expect(selectSimilarRefusal(session)).toBe(
      "Part of the shared Header: select an element outside it to find similar ones.",
    );
    session.select(footer);
    expect(hideRefusal(session, false)).toBe("Part of the shared Footer: leave it off in Layers.");
    expect(selectSimilarRefusal(session)).toBe(
      "Part of the shared Footer: select an element outside it to find similar ones.",
    );
    // An element of the page: none.
    session.select(site.pages[site.homePageId]?.doc.content[0]?.props.id ?? null);
    expect(selectSimilarRefusal(session)).toBeUndefined();
    session.select(footer);
    // Locked in Content mode first, whatever it's part of.
    expect(hideRefusal(session, true)).toBe(
      "The layout is locked in Content mode: switch to Design mode to change it.",
    );
  });
});
