import {
  copiedNodeId,
  isNodeDoc,
  type NodeDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import {
  type ComponentDef,
  type ComponentLibrary,
  siteLibrary,
  withStoredComponents,
} from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import type { EditorUsage } from "../../shared/usage.js";
import { currentPage } from "../editor/editor-session.js";
import { sessionWith } from "../testing/fixtures.js";
import { setUsageLog } from "../usage.js";
import {
  addComponent,
  addItems,
  addSharedCopy,
  addTarget,
  addTargetFor,
  forLevel,
  groupItems,
  noElementsHint,
  presetKey,
  sharedSectionItems,
  suggestedItems,
  suggestedTypes,
  withFavourites,
} from "./add-items.js";

/** A page: a Hero, then a Section holding a Heading and an FAQ with one question. */
const PAGE: NodeDoc[] = [
  { type: "Hero", props: { id: "hero" } },
  {
    type: "Section",
    props: {
      id: "section",
      content: [
        { type: "Heading", props: { id: "heading" } },
        {
          type: "Faq",
          props: { id: "faq", items: [{ type: "FaqItem", props: { id: "question" } }] },
        },
      ],
    },
  },
];

const target = (type: string, selected: string | null, point?: { index: number }) =>
  addTarget(siteLibrary, PAGE, type, selected, point);

describe("addItems (F-ED-1, ADR 0005)", () => {
  it("offers sections and elements, never the Header, Footer or an FAQ's questions", () => {
    const of = (place: string) =>
      Object.entries(siteLibrary.components)
        .filter(([, def]) => (def.place ?? "element") === place)
        .map(([type]) => type);
    const sections = addItems(siteLibrary, "sections").map((item) => item.type);
    const elements = addItems(siteLibrary, "elements");

    // Every section and element, a family added later's too: elements in the library's order,
    // sections from A to Z (#523).
    expect(sections.toSorted()).toEqual(of("section").toSorted());
    expect(elements.filter((item) => !item.preset).map((item) => item.type)).toEqual(of("element"));
    expect(elements.slice(0, 2)).toEqual([
      { type: "Heading", label: "Heading", icon: "letter-h", category: "Text" },
      { type: "Text", label: "Text", icon: "text-align-start", category: "Text" },
    ]);
    for (const left of ["Header", "Footer", "FaqItem", "CarouselSlide"]) {
      expect([...sections, ...elements.map((item) => item.type)]).not.toContain(left);
    }
  });

  it("offers a site's own components first, by name, in a group of their own (C7, #2165)", () => {
    const own = [
      testComponent("section000000000", { place: "section", label: "Prices", category: "Heroes" }),
      testComponent("another000000000", { place: "section", label: "Awards\u200B " }),
      testComponent("element000000000"),
    ];
    const list = withStoredComponents(siteLibrary, own);
    const item = { icon: "puzzle", category: "Made for your site" };

    expect(addItems(list, "sections")).toEqual([
      { ...item, type: own[1]?.type, label: "Awards", ownComponent: own[1]?.id },
      {
        ...item,
        type: own[0]?.type,
        label: "Prices",
        ownComponent: own[0]?.id,
        keywords: "Heroes",
      },
      ...addItems(siteLibrary, "sections"),
    ]);
    expect(addItems(list, "elements")).toEqual([
      { ...item, type: own[2]?.type, label: "Own", ownComponent: own[2]?.id },
      ...addItems(siteLibrary, "elements"),
    ]);
  });

  it("offers Custom Code in Advanced mode only (2.11, F-ED-11)", () => {
    const elements = addItems(siteLibrary, "elements");
    const types = (level: "simple" | "advanced") =>
      forLevel(elements, level).map((item) => item.type);

    expect(elements.find((item) => item.type === "CustomCode")?.advancedOnly).toBe(true);
    expect(types("advanced")).toContain("CustomCode");
    expect(types("simple")).not.toContain("CustomCode");
    expect(types("simple")).toContain("Heading");
  });

  it("offers a component's presets after it, each an entry of its own (2.11, F-CM-7)", () => {
    const elements = addItems(siteLibrary, "elements");
    const at = elements.findIndex((item) => item.type === "Button");

    expect(elements[at + 1]).toEqual({
      type: presetKey("Button", "booking"),
      label: "Booking button",
      icon: "calendar-check",
      category: elements[at]?.category,
      preset: true,
    });
  });

  it("finds by name or group, ignoring case, and groups elements by category", () => {
    const elements = addItems(siteLibrary, "elements");

    const groups = groupItems(elements, "");

    // In the order their first items come, each holding its category's items in order.
    expect(groups.map((group) => group.category)).toEqual([
      ...new Set(elements.map((item) => item.category)),
    ]);
    for (const group of groups) {
      expect(group.items).toEqual(elements.filter((item) => item.category === group.category));
    }
    expect(groups[0]?.category).toBe("Text");
    expect(groupItems(elements, "  MEDIA ").map((group) => group.category)).toEqual([
      "Images and media",
    ]);
    // A word no item has.
    expect(groupItems(elements, "zebra")).toEqual([]);
  });

  it("keeps a section's presets right after it, wherever their names sort", () => {
    const section = (label: string, presets: NonNullable<ComponentDef["presets"]> = []) =>
      ({ ...siteLibrary.components.Hero, label, presets }) as ComponentDef;
    const library: ComponentLibrary = {
      components: {
        Zoo: section("Zoo", [{ id: "aquarium", label: "Aquarium", icon: "fish", values: {} }]),
        Bakery: section("Bakery"),
      },
    };

    expect(addItems(library, "sections").map((item) => item.label)).toEqual([
      "Bakery",
      "Zoo",
      "Aquarium",
    ]);
  });

  it("lists sections in one group from A to Z, still found by their category (#523)", () => {
    const sections = addItems(siteLibrary, "sections");
    const labels = sections.map((item) => item.label);

    expect(labels).toEqual(labels.toSorted((a, b) => a.localeCompare(b)));
    expect(groupItems(sections, "").map((group) => group.category)).toEqual(["All sections"]);
    // Its category is a word to find it by, not a heading.
    expect(sections.find((item) => item.type === "Faq")).toMatchObject({
      category: "All sections",
      keywords: "Questions and answers",
    });
    expect(groupItems(sections, "  QUESTIONS ")).toEqual([
      { category: "All sections", items: sections.filter((item) => item.type === "Faq") },
    ]);
    expect(
      groupItems(sections, "heroes").flatMap((group) => group.items.map((item) => item.type)),
    ).toContain("Hero");
  });
});

describe("addTarget", () => {
  it("puts a section at the + button's place, after the selection's section, or at the end", () => {
    expect(target("Hero", "heading", { index: 0 })).toEqual({
      parentId: null,
      slot: null,
      index: 0,
    });
    expect(target("Hero", null, { index: 9 })?.index).toBe(2);
    expect(target("Hero", "hero")?.index).toBe(1);
    expect(target("Hero", "question")?.index).toBe(2);
    expect(target("Hero", null)?.index).toBe(2);
  });

  it("puts an element into the selected section, or after the selected element", () => {
    expect(target("Text", "section")).toEqual({ parentId: "section", slot: "content", index: 2 });
    expect(target("Text", "heading")).toEqual({ parentId: "section", slot: "content", index: 1 });
    // A question takes no Text, nor does the FAQ's list: after the FAQ, in the Section.
    expect(target("Text", "question")).toEqual({
      parentId: "section",
      slot: "content",
      index: 2,
    });
  });

  it("falls back to the nearest section that takes it, or nowhere", () => {
    // The Hero has no room for elements: the Section after it.
    expect(target("Text", "hero")?.parentId).toBe("section");
    expect(target("Text", null)?.parentId).toBe("section");
    expect(addTarget(siteLibrary, [PAGE[0] as NodeDoc], "Text", null)).toBeUndefined();
    expect(addTarget(siteLibrary, [], "Text", null)).toBeUndefined();
  });
});

/** A session on the starter site, with the home page's content replaced by `content`. */
function sessionWithContent(content: NodeDoc[]) {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content = content;
  return sessionWith(site);
}

describe("the Elements tab's hint when nothing can be added (#1012)", () => {
  it("says the page has no sections yet", () => {
    expect(noElementsHint(sessionWithContent([]))).toBe(
      "This page has no sections yet. Add a Section from Sections, then elements inside it.",
    );
  });

  it("says the selected section holds no elements, and where they go", () => {
    const session = sessionWithContent([{ type: "Hero", props: { id: "hero" } }]);
    session.select("hero");
    expect(noElementsHint(session)).toBe(
      "The selected section, Hero, holds no elements of its own. Elements go inside a Section: add one from Sections, or select one.",
    );
    expect(addTargetFor(session, "Heading")).toBeUndefined();
  });

  it("says none of the page's sections holds elements, with nothing selected", () => {
    const session = sessionWithContent([{ type: "Hero", props: { id: "hero" } }]);
    expect(noElementsHint(session)).toBe(
      "Elements go inside a Section, and this page has none. Add one from Sections.",
    );
  });
});

describe("addComponent", () => {
  it("puts the Announcement bar above the Header on every page, once (6.4)", () => {
    const session = sessionWith();
    const header = () => session.history.document.getState().layout.header;
    const before = header().map((node) => node.type);
    const page = () => currentPage(session)?.doc.content ?? [];
    const content = page().length;

    expect(addComponent(session, "AnnouncementBar")).toBe(true);
    const [bar] = header();
    expect(bar).toMatchObject({
      type: "AnnouncementBar",
      props: siteLibrary.components.AnnouncementBar?.defaults,
    });
    expect(header().map((node) => node.type)).toEqual(["AnnouncementBar", ...before]);
    expect(page()).toHaveLength(content);
    expect(session.ui.getState().nodeId).toBe(bar?.props.id);
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "Added Announcement bar",
    ]);

    // A second click shows the one there.
    session.select(null);
    expect(addComponent(session, "AnnouncementBar")).toBe(true);
    expect(header().filter((node) => node.type === "AnnouncementBar")).toHaveLength(1);
    expect(session.ui.getState().nodeId).toBe(bar?.props.id);
    expect(session.history.entries()).toHaveLength(1);

    session.history.undo();
    expect(header().map((node) => node.type)).toEqual(before);
  });

  it("marks what an AI made up in a component's starting words, placed by a click (#2169)", () => {
    const card = testComponent("pricecard0000000", {
      place: "section",
      fields: { text: { kind: "text", label: "Text" }, by: { kind: "text", label: "By" } },
      defaults: { text: "The best cut in town", by: "Us" },
    });
    const placed = (madeUp?: readonly string[], notKnown: readonly string[] = []) => {
      const site = starterSite();
      site.components[card.id] = card;
      const session = sessionWith(site);
      if (madeUp !== undefined) session.madeUp.set(card, { madeUp, notKnown });
      expect(addComponent(session, card.type)).toBe(true);
      expect(session.history.entries()).toHaveLength(1);
      return currentPage(session)?.doc.content.find((node) => node.type === card.type)?.props;
    };
    expect(placed(["text"])?.examples).toEqual({ text: true });
    // One an AI changed that left words nobody can say of: they may be the person's (#2169).
    expect(placed(["text"], ["by"])?.examples).toEqual({ text: true });
    expect(placed([], ["text", "by"])).not.toHaveProperty("examples");
    // The person's own, or one from before the app opened: nothing to tell.
    expect(placed()).not.toHaveProperty("examples");
  });

  it("puts Contact buttons after the Footer on every page, once (6.16d)", () => {
    const session = sessionWith();
    const footer = () => session.history.document.getState().layout.footer;
    const before = footer().map((node) => node.type);
    const content = currentPage(session)?.doc.content.length;

    expect(addComponent(session, "ContactButtons")).toBe(true);
    const buttons = footer().at(-1);
    expect(footer().map((node) => node.type)).toEqual([...before, "ContactButtons"]);
    expect(currentPage(session)?.doc.content).toHaveLength(content ?? 0);
    expect(session.ui.getState().nodeId).toBe(buttons?.props.id);
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "Added Contact buttons",
    ]);

    // A second click shows the ones there.
    session.select(null);
    expect(addComponent(session, "ContactButtons")).toBe(true);
    expect(footer().filter((node) => node.type === "ContactButtons")).toHaveLength(1);
    expect(session.ui.getState().nodeId).toBe(buttons?.props.id);

    session.history.undo();
    expect(footer().map((node) => node.type)).toEqual(before);
  });

  it("puts an Announcement bar dropped on a page on that page", () => {
    const session = sessionWith();
    expect(addComponent(session, "AnnouncementBar", { index: 0 })).toBe(true);
    expect(currentPage(session)?.doc.content[0]?.type).toBe("AnnouncementBar");
    expect(
      session.history.document
        .getState()
        .layout.header.some((node) => node.type === "AnnouncementBar"),
    ).toBe(false);
  });

  it("puts the Announcement bar on a page that hides the Header, which shows none of it", () => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.settings.hideHeader = true;
    site.layout.header.unshift({ type: "AnnouncementBar", props: { id: "every-page" } });
    const session = sessionWith(site);
    const header = () => session.history.document.getState().layout.header;
    const before = header();

    expect(addComponent(session, "AnnouncementBar")).toBe(true);
    // Where a click puts any section: here, at the end of the page.
    const added = currentPage(session)?.doc.content.at(-1);
    expect(added?.type).toBe("AnnouncementBar");
    expect(added?.props.id).not.toBe("every-page");
    expect(session.ui.getState().nodeId).toBe(added?.props.id);
    expect(header()).toEqual(before);
  });

  it("adds with its defaults as one “Added …” step that selects it, undone in one go", () => {
    const session = sessionWith();
    const content = () => currentPage(session)?.doc.content ?? [];
    session.select("heading-1");

    expect(addComponent(session, "Text")).toBe(true);
    expect(addComponent(session, "Hero", { index: 0 })).toBe(true);

    const [hero, section] = content();
    const added = (section?.props.content as NodeDoc[] | undefined)?.[1];
    expect(hero?.type).toBe("Hero");
    expect(added).toMatchObject({ type: "Text", props: siteLibrary.components.Text?.defaults });
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "Added Text",
      "Added Hero",
    ]);
    expect(session.ui.getState().nodeId).toBe(hero?.props.id);
    session.history.undo();
    expect(content()).toHaveLength(1);
  });

  it("adds a preset as its component with the preset's values, named as the component (2.11)", () => {
    const session = sessionWith();
    const content = () => currentPage(session)?.doc.content ?? [];
    session.select("heading-1");

    expect(addTargetFor(session, presetKey("Button", "booking"))).toBeDefined();
    expect(addComponent(session, presetKey("Button", "booking"))).toBe(true);

    const added = (content()[0]?.props.content as NodeDoc[] | undefined)?.[1];
    expect(added).toMatchObject({
      type: "Button",
      props: { ...siteLibrary.components.Button?.defaults, label: "Book now" },
    });
    expect(session.history.entries().map((entry) => entry.label)).toEqual(["Added Button"]);
    // A preset the library doesn't have places nothing.
    expect(addTargetFor(session, presetKey("Button", "gone"))).toBeUndefined();
    expect(addComponent(session, presetKey("Button", "gone"))).toBe(false);
  });

  it("gives every element in what it adds an id of its own, each time (2.9)", () => {
    const session = sessionWith();
    session.select("heading-1");

    expect(addComponent(session, "Columns")).toBe(true);
    expect(addComponent(session, "Columns")).toBe(true);

    const ids: string[] = [];
    const walk = (nodes: readonly NodeDoc[]) => {
      for (const node of nodes) {
        ids.push(node.props.id);
        for (const value of Object.values(node.props)) {
          if (Array.isArray(value) && value.every(isNodeDoc)) walk(value);
        }
      }
    };
    walk(currentPage(session)?.doc.content ?? []);
    // Two Columns, two columns each, a Text in each column.
    expect(ids.filter((id) => !["section-1", "heading-1", "text-1"].includes(id))).toHaveLength(10);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain("column-0");
  });

  it("adds nothing where nothing takes it, or for an unknown component", () => {
    const session = sessionWithContent([]);

    expect(addComponent(session, "Text")).toBe(false);
    expect(addComponent(session, "Nothing")).toBe(false);
    expect(session.history.entries()).toEqual([]);
  });

  it("starts a slot the parent doesn't have yet", () => {
    const session = sessionWithContent([{ type: "Section", props: { id: "s" } }]);

    addComponent(session, "Heading");

    expect(currentPage(session)?.doc.content[0]?.props.content).toMatchObject([
      { type: "Heading" },
    ]);
  });
});

const HOURS = "shared-hours" as SharedSectionId;
const TEAM = "shared-team" as SharedSectionId;

/**
 * A site with two shared sections, and a home page with `content`: by default a Hero, a Section
 * and a linked copy of "Opening hours", whose section holds a Heading and has an anchor.
 */
function sharedSite(
  content: NodeDoc[] = [
    { type: "Hero", props: { id: "hero" } },
    { type: "Section", props: { id: "section", content: [] } },
    { type: SHARED_COPY_TYPE, props: { id: "c1", sharedSectionId: HOURS } },
  ],
): SiteDoc {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content = content;
  return {
    ...site,
    sharedSections: {
      [TEAM]: {
        id: TEAM,
        name: "Team",
        section: { type: "Section", props: { id: "team", content: [] } },
      },
      [HOURS]: {
        id: HOURS,
        name: "Opening hours",
        section: {
          type: "Section",
          props: {
            id: "s",
            advanced: { anchorId: "hours" },
            content: [{ type: "Heading", props: { id: "t", text: "Hours" } }],
          },
        },
      },
    },
  };
}

describe("shared sections in the Add panel (F-ED-23)", () => {
  it("lists the site's shared sections by name, under their own group", () => {
    expect(sharedSectionItems(sharedSite(), siteLibrary)).toEqual([
      {
        type: HOURS,
        label: "Opening hours",
        icon: "rectangle-horizontal",
        category: "Shared sections",
        sharedSectionId: HOURS,
      },
      {
        type: TEAM,
        label: "Team",
        icon: "rectangle-horizontal",
        category: "Shared sections",
        sharedSectionId: TEAM,
      },
    ]);
    expect(sharedSectionItems(starterSite(), siteLibrary)).toEqual([]);
  });

  it("adds after a copy, never into it, for anything selected inside the copy", () => {
    const site = sharedSite();
    const content = site.pages[site.homePageId]?.doc.content ?? [];
    const inCopy = copiedNodeId("c1", "t");

    // A section goes after the copy; an element into the nearest section of the page's own.
    expect(addTarget(siteLibrary, content, "Hero", inCopy)).toEqual({
      parentId: null,
      slot: null,
      index: 3,
    });
    expect(addTarget(siteLibrary, content, "Heading", inCopy)).toEqual({
      parentId: "section",
      slot: "content",
      index: 0,
    });
  });

  it("places a linked copy after the selected section, as one step that selects it", () => {
    const session = sessionWith(sharedSite());
    const content = () => currentPage(session)?.doc.content ?? [];
    session.select("hero");

    expect(addSharedCopy(session, HOURS)).toBe(true);

    const added = content()[1];
    expect(added).toMatchObject({ type: SHARED_COPY_TYPE, props: { sharedSectionId: HOURS } });
    // The page already shows the section's anchors in copy c1: this copy gets its own.
    expect(added?.props.anchorSuffix).toBe("2");
    expect(session.ui.getState().nodeId).toBe(copiedNodeId(added?.props.id ?? "", "s"));
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "Added a copy of “Opening hours”",
    ]);
    session.history.undo();
    expect(content().map((node) => node.props.id)).toEqual(["hero", "section", "c1"]);
  });

  it("places a copy at the canvas's +, after a copy whose element is selected, or last", () => {
    const session = sessionWith(sharedSite());
    /** The page's top level: each section's type, or the shared section a copy shows. */
    const shown = () =>
      currentPage(session)?.doc.content.map((node) => node.props.sharedSectionId ?? node.type);

    addSharedCopy(session, TEAM, { index: 0 });
    session.select(copiedNodeId("c1", "t"));
    addSharedCopy(session, TEAM);
    session.select(null);
    addSharedCopy(session, TEAM);

    expect(shown()).toEqual([TEAM, "Hero", "Section", HOURS, TEAM, TEAM]);
  });

  it("places nothing for a shared section the site doesn't have", () => {
    const session = sessionWith(sharedSite());

    expect(addSharedCopy(session, "shared-gone" as SharedSectionId)).toBe(false);
    expect(session.history.entries()).toEqual([]);
  });
});

describe("withFavourites (F-ED-26, UX-10)", () => {
  it("leads with favourites, then recently used, each kept in its own category too", () => {
    const items = addItems(siteLibrary, "sections");
    const ordered = withFavourites(items, ["Faq", "gone"], ["Hero", "Faq"]);

    expect(ordered.slice(0, 3).map((item) => [item.category, item.type])).toEqual([
      ["Favourites", "Faq"],
      ["Recently used", "Hero"],
      ["Recently used", "Faq"],
    ]);
    expect(ordered.slice(0, 3).every((item) => item.repeat)).toBe(true);
    // A key no item has (a shared section deleted, an element) is left out.
    expect(ordered.slice(3)).toEqual(items);
    expect(withFavourites(items, [], [])).toEqual(items);
  });

  it("finds each item once while searching, in its own group", () => {
    const ordered = withFavourites(addItems(siteLibrary, "sections"), ["Hero"], ["Faq"]);

    expect(groupItems(ordered, "hero").map((group) => group.category)).toEqual(["All sections"]);
    expect(groupItems(ordered, "favourites").map((group) => group.category)).toEqual([
      "Favourites",
    ]);
    expect(
      groupItems(ordered, "")
        .map((group) => group.category)
        .slice(0, 2),
    ).toEqual(["Favourites", "Recently used"]);
  });
});

describe("adding to the Footer's columns (HF-4, 5.39)", () => {
  /** A session whose Footer has one column holding a Text, and the Footer. */
  function withColumn() {
    const site = starterSite();
    const footer = site.layout.footer.find((node) => node.type === "Footer");
    if (footer === undefined) throw new Error("no Footer");
    footer.props.columns = [
      {
        type: "FooterColumn",
        props: { id: "col", content: [{ type: "Text", props: { id: "t", text: "<p>Hi</p>" } }] },
      },
    ];
    const session = sessionWith(site);
    const columns = () =>
      (session.history.document.getState().layout.footer.find((node) => node.type === "Footer")
        ?.props.columns ?? []) as NodeDoc[];
    const typesIn = (column: NodeDoc | undefined) =>
      ((column?.props.content ?? []) as NodeDoc[]).map((node) => node.type);
    return { session, footerId: String(footer.props.id), columns, typesIn };
  }

  it("puts an element beside the selected one in its column, on every page, as one step", () => {
    const { session, columns, typesIn } = withColumn();
    const page = () => currentPage(session)?.doc.content ?? [];
    const before = page().length;
    session.select("t");

    expect(addComponent(session, "SocialLinks")).toBe(true);
    expect(typesIn(columns()[0])).toEqual(["Text", "SocialLinks"]);
    expect(page()).toHaveLength(before);
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "Added shared Social links",
    ]);

    session.history.undo();
    expect(typesIn(columns()[0])).toEqual(["Text"]);
  });

  it("puts Contact details in the last column, and a new column in the Footer itself", () => {
    const { session, footerId, columns, typesIn } = withColumn();
    const page = () => currentPage(session)?.doc.content ?? [];
    const before = page().length;
    session.select(footerId);

    expect(addComponent(session, "ContactDetails")).toBe(true);
    expect(typesIn(columns()[0])).toEqual(["Text", "ContactDetails"]);
    expect(page()).toHaveLength(before);
    session.select(footerId);
    expect(addComponent(session, "FooterColumn")).toBe(true);
    expect(columns().map((column) => column.type)).toEqual(["FooterColumn", "FooterColumn"]);
  });

  it("puts on the page what no column takes, and adds no fourth column", () => {
    const { session, footerId, columns, typesIn } = withColumn();
    const page = () => currentPage(session)?.doc.content ?? [];
    session.select("t");
    // An element goes in the page's last section, as with nothing selected there.
    expect(addTargetFor(session, "Button")?.parentId).toBe(page().at(-1)?.props.id);
    // A section goes at the end of the page, as with nothing selected; Contact buttons after the
    // Footer, on every page.
    expect(addTargetFor(session, "Hero")).toEqual({
      parentId: null,
      slot: null,
      index: page().length,
    });
    expect(addComponent(session, "Hero")).toBe(true);
    expect(page().at(-1)?.type).toBe("Hero");
    session.select(footerId);
    expect(addComponent(session, "ContactButtons")).toBe(true);
    expect(session.history.document.getState().layout.footer.at(-1)?.type).toBe("ContactButtons");
    expect(typesIn(columns()[0])).toEqual(["Text"]);

    session.select(footerId);
    expect(addComponent(session, "FooterColumn")).toBe(true);
    session.select(footerId);
    expect(addComponent(session, "FooterColumn")).toBe(true);
    session.select(footerId);
    expect(addTargetFor(session, "FooterColumn")).toBeUndefined();
  });

  it("adds one Menu links to the Footer, and refuses a second (5.39)", () => {
    const { session, columns, typesIn } = withColumn();
    session.select("t");
    expect(addComponent(session, "MenuLinks")).toBe(true);
    expect(typesIn(columns()[0])).toEqual(["Text", "MenuLinks"]);

    session.select("t");
    expect(addTargetFor(session, "MenuLinks")).toBeUndefined();
    expect(addComponent(session, "MenuLinks")).toBe(false);
    expect(typesIn(columns()[0])).toEqual(["Text", "MenuLinks"]);
  });

  it("suggests what a Footer column takes, Menu links among them", () => {
    const { session } = withColumn();
    const footer = session.history.document.getState().layout.footer;
    expect(suggestedTypes(siteLibrary, footer, "col")).toEqual(
      expect.arrayContaining(["MenuLinks", "ContactDetails", "Newsletter", "Heading"]),
    );
  });
});

describe("the Suggested group (SP-12)", () => {
  const column = (id: string): NodeDoc => ({ type: "Column", props: { id, content: [] } });
  const content: NodeDoc[] = [
    {
      type: "Section",
      props: {
        id: "s",
        content: [
          { type: "Heading", props: { id: "h", text: "Hi" } },
          {
            type: "List",
            props: { id: "list", items: [{ type: "ListItem", props: { id: "li", text: "One" } }] },
          },
          { type: "Columns", props: { id: "two", columns: [column("c1"), column("c2")] } },
          {
            type: "Columns",
            props: { id: "four", columns: ["d1", "d2", "d3", "d4"].map(column) },
          },
        ],
      },
    },
  ];
  const suggested = (id: string | null) => suggestedTypes(siteLibrary, content, id);

  it("suggests what a selected element's slots name as theirs, and what goes beside an item", () => {
    expect(suggested("list")).toEqual(["ListItem"]);
    expect(suggested("li")).toEqual(["ListItem"]);
    expect(suggested("two")).toEqual(["Column"]);
    expect(suggested("c1")).toEqual(["Column"]);
    expect(suggestedItems(siteLibrary, ["ListItem"])).toEqual([
      {
        type: "ListItem",
        label: "List item",
        icon: "circle-small",
        category: "Suggested",
        repeat: true,
        suggested: true,
      },
    ]);
  });

  it("suggests nothing where anything fits, a slot is full, or nothing is selected", () => {
    expect(suggested("s")).toEqual([]);
    expect(suggested("h")).toEqual([]);
    expect(suggested("four")).toEqual([]);
    expect(suggested("d1")).toEqual([]);
    expect(suggested(null)).toEqual([]);
  });

  it("adds no fifth column, and a Column into Columns with room", () => {
    expect(addTarget(siteLibrary, content, "Column", "four")).toBeUndefined();
    expect(addTarget(siteLibrary, content, "Column", "c1")).toEqual({
      parentId: "two",
      slot: "columns",
      index: 1,
    });
  });
});

describe("adds in the usage summary (5.40)", () => {
  afterEach(() => {
    setUsageLog(undefined);
  });

  it("counts a section or element added by its type, and nothing when nothing was added", () => {
    const counted = vi.fn(async (_usage: EditorUsage) => null);
    setUsageLog(counted);
    const session = sessionWithContent([{ type: "Hero", props: { id: "hero" } }]);
    session.select("hero");

    expect(addComponent(session, "Heading")).toBe(false);
    session.select(null);
    expect(addComponent(session, "Hero")).toBe(true);

    expect(counted.mock.calls.map(([usage]) => usage)).toEqual([{ kind: "added", type: "Hero" }]);
  });

  it("counts one of the site's own as that, never which it is (#2165)", () => {
    const counted = vi.fn(async (_usage: EditorUsage) => null);
    setUsageLog(counted);
    const card = testComponent("card000000000000", { place: "section" });
    const session = sessionWith({ ...starterSite(), components: { [card.id]: card } });
    expect(addComponent(session, card.type)).toBe(true);
    expect(counted.mock.calls).toEqual([[{ kind: "added", type: "custom" }]]);
  });
});
