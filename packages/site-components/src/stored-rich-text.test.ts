import { createSite, type NodeDoc, type SiteDoc } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { withStoredComponents } from "./stored-component.js";
import { siteWithCleanRichText, withCleanRichText } from "./stored-rich-text.js";

const HOSTILE = '<p>Hi<script>alert(1)</script><img src="x" onerror="alert(1)"></p>';
const CLEAN = "<p>Hi</p>";

const text = (id: string, html: string): NodeDoc => ({ type: "Text", props: { id, text: html } });
const section = (id: string, content: NodeDoc[]): NodeDoc => ({
  type: "Section",
  props: { id, content },
});

function siteWith(nodes: NodeDoc[], shared?: NodeDoc): SiteDoc {
  const site = createSite({
    name: "Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "404",
  });
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("No home page");
  return {
    ...site,
    layout: { ...site.layout, header: [text("head", HOSTILE)], footer: [] },
    pages: { ...site.pages, [home.id]: { ...home, doc: { ...home.doc, content: nodes } } },
    sharedSections:
      shared === undefined
        ? {}
        : ({ "shared-a": { id: "shared-a", name: "Hours", section: shared } } as never),
  };
}

describe("withCleanRichText (S23)", () => {
  it("cleans rich text in elements and their slots, and leaves other fields as they are", () => {
    const heading: NodeDoc = { type: "Heading", props: { id: "h", text: "<b>Prices</b>" } };
    const nodes = [section("s", [heading, text("t", HOSTILE)])];

    const cleaned = withCleanRichText(nodes, siteLibrary);

    expect(cleaned).toEqual([section("s", [heading, text("t", CLEAN)])]);
    // A heading's text is plain text, drawn escaped: kept as it is, the same object.
    expect((cleaned[0]!.props.content as NodeDoc[])[0]).toBe(heading);
    expect(nodes[0]).toEqual(section("s", [heading, text("t", HOSTILE)]));
  });

  it("gives back the same nodes when nothing needs cleaning", () => {
    const nodes = [section("s", [text("t", '<p><a href="webforge:page/page-a">About</a></p>')])];
    expect(withCleanRichText(nodes, siteLibrary)).toBe(nodes);
  });

  it("leaves an element it doesn't know as it is", () => {
    const nodes: NodeDoc[] = [{ type: "Gone", props: { id: "g", text: HOSTILE } }];
    expect(withCleanRichText(nodes, siteLibrary)).toBe(nodes);
  });
});

describe("rich text in a list's items (#2942)", () => {
  const TEAM = testComponent("teamcards0000000", {
    fields: {
      members: {
        kind: "list",
        label: "Members",
        itemLabel: "Member",
        fields: { bio: { kind: "richtext", label: "Bio" }, name: { kind: "text", label: "Name" } },
        defaults: {},
      },
    },
    defaults: {},
  });
  const library = withStoredComponents(siteLibrary, [TEAM]);
  const team = (members: readonly unknown[]): NodeDoc => ({
    type: TEAM.type,
    props: { id: "team", members: members as never },
  });

  it("is cleaned in every item, those past the most a page draws too, and nothing else is", () => {
    const items = Array.from({ length: 101 }, (_, id) => ({
      id: String(id),
      name: HOSTILE,
      bio: id === 0 || id === 100 ? HOSTILE : CLEAN,
    }));
    const [cleaned] = withCleanRichText([team(items)], library);
    const members = cleaned?.props.members as unknown as typeof items;
    expect(members.map(({ bio }) => bio)).toEqual(items.map(() => CLEAN));
    // Plain text, drawn escaped: as it was, and an item that needed nothing is the same object.
    expect(members[0]?.name).toBe(HOSTILE);
    expect(members[1]).toBe(items[1]);
  });

  it("gives back the same element when none needs cleaning", () => {
    const nodes = [team([{ id: "a", bio: CLEAN }, null, { id: "b" }])];
    expect(withCleanRichText(nodes, library)).toBe(nodes);
  });
});

describe("siteWithCleanRichText (S23)", () => {
  /** A design of a Blog's with `before` above each post and `after` below. */
  const blog = (before: NodeDoc[], after: NodeDoc[]) =>
    ({ blog: { id: "blog", design: { before, after } } }) as never;

  /**
   * For each part of a site, the hostile text it can hold, or `null` for one that holds no elements
   * (#2826): a part added to a site doesn't type-check here until it says which, and one that holds
   * elements is cleaned by the model's `withElementLists`.
   */
  const HOSTILE_IN = {
    pages: { p: { id: "p", doc: { root: { props: {} }, content: [text("t", HOSTILE)] } } },
    layout: { header: [text("h", HOSTILE)], footer: [text("f", HOSTILE)] },
    sharedSections: { s: { id: "s", name: "Hours", section: section("s", [text("t", HOSTILE)]) } },
    collections: blog([section("b", [text("t", HOSTILE)])], [text("a", HOSTILE)]),
    settings: null,
    theme: null,
    media: null,
    code: null,
    menu: null,
    components: null,
    formatVersion: null,
    pageOrder: null,
    homePageId: null,
  } satisfies { readonly [Part in keyof SiteDoc]-?: unknown };

  it("cleans every part of a site that holds elements, a Blog's design among them (#2826)", () => {
    const base = { ...siteWith([]), layout: { header: [], footer: [] } } as unknown as SiteDoc;
    for (const [part, value] of Object.entries(HOSTILE_IN)) {
      if (value === null) continue;
      const cleaned = siteWithCleanRichText({ ...base, [part]: value } as SiteDoc, siteLibrary);
      expect(JSON.stringify(value), part).toContain("onerror");
      expect(cleaned[part as keyof SiteDoc], part).toEqual(
        JSON.parse(
          JSON.stringify(value).replaceAll(JSON.stringify(HOSTILE), JSON.stringify(CLEAN)),
        ),
      );
    }
  });

  it("cleans one part of a Blog's design and leaves the rest as they are (#2826)", () => {
    const kept = [text("a", CLEAN)];
    const site = { ...siteWith([]), collections: blog([text("b", HOSTILE)], kept) } as SiteDoc;
    const cleaned = siteWithCleanRichText(site, siteLibrary);
    const design = (cleaned.collections as Record<string, { design: Record<string, unknown> }>).blog
      ?.design;
    expect(design?.before).toEqual([text("b", CLEAN)]);
    expect(design?.after).toBe(kept);
    expect(cleaned.pages[site.homePageId]).toBe(site.pages[site.homePageId]);
  });

  it("cleans the pages, the Header and Footer, and the shared sections", () => {
    const site = siteWith([text("t", HOSTILE)], section("shared", [text("st", HOSTILE)]));

    const cleaned = siteWithCleanRichText(site, siteLibrary);

    expect(cleaned.layout.header).toEqual([text("head", CLEAN)]);
    expect(cleaned.pages[site.homePageId]?.doc.content).toEqual([text("t", CLEAN)]);
    expect(cleaned.sharedSections["shared-a" as never]?.section).toEqual(
      section("shared", [text("st", CLEAN)]),
    );
    // What needed nothing keeps its objects, so autosave writes only what was cleaned.
    expect(cleaned.layout.footer).toBe(site.layout.footer);
    const notFound = Object.values(site.pages).find((page) => page.kind === "not-found");
    expect(notFound && cleaned.pages[notFound.id]).toBe(notFound);
    expect(cleaned.theme).toBe(site.theme);
  });

  it("cleans the elements a file puts in a rich text's place, as a list of them", () => {
    const holder: NodeDoc = {
      type: "Text",
      props: { id: "outer", text: [text("inner", HOSTILE)] as never },
    };

    expect(withCleanRichText([holder], siteLibrary)).toEqual([
      { type: "Text", props: { id: "outer", text: [text("inner", CLEAN)] } },
    ]);
  });

  it("cleans each device's rich text a file sets per device, which no component's is (C4)", () => {
    const perDevice: NodeDoc = {
      type: "Text",
      props: { id: "t", text: { $responsive: { desktop: CLEAN, mobile: HOSTILE } } as never },
    };
    const site = siteWith([perDevice]);

    const cleaned = siteWithCleanRichText(site, siteLibrary);

    expect(cleaned.pages[cleaned.homePageId]?.doc.content).toEqual([
      {
        type: "Text",
        props: { id: "t", text: { $responsive: { desktop: CLEAN, mobile: CLEAN } } },
      },
    ]);
    const clean: NodeDoc = {
      type: "Text",
      props: { id: "t", text: { $responsive: { desktop: CLEAN } } as never },
    };
    expect(withCleanRichText([clean], siteLibrary)[0]).toBe(clean);
  });

  it("gives back the same site when nothing needs cleaning", () => {
    const site = siteWith([text("t", CLEAN)]);
    const clean = { ...site, layout: { ...site.layout, header: [] } };
    expect(siteWithCleanRichText(clean, siteLibrary)).toBe(clean);
  });
});
