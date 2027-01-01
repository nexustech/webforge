import type { CollectionId, NodeDoc, PageId, SiteDoc } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { siteLibrary, withStoredComponents } from "@webforge/site-components";
import { DEFINED_FIELD_OPTIONS } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../../shared/starter-site.js";
import { fieldTarget } from "../field-target.js";
import { fieldsFor, panelSlice, sameSlice } from "./edit-panel-fields.js";

const BLOG = "blog000000000000" as CollectionId;
const POST = "post000000000000" as PageId;

const picture = (id: string): NodeDoc => ({ type: "Image", props: { id } });

/** The starter site with a Blog whose design shows a picture, and a post with one of its own. */
function siteWithPost(): SiteDoc {
  const site = starterSite();
  site.collections[BLOG] = {
    id: BLOG,
    preset: "blog",
    name: "Blog",
    folder: "blog",
    fields: [],
    design: { before: [picture("in-design")], after: [] },
  };
  site.pages[POST] = {
    id: POST,
    kind: "page",
    slug: "spring",
    folder: "blog",
    title: "Spring",
    collection: BLOG,
    settings: { hideHeader: false, hideFooter: false, hideFromNavigation: false },
    doc: { root: { props: {} }, content: [picture("in-post")] },
  };
  site.pageOrder.push(POST);
  return site;
}

/** The names of the fields the Edit panel shows for `nodeId` on the post. */
function shown(site: SiteDoc, nodeId: string): string[] {
  const target = fieldTarget(site, siteLibrary, POST, nodeId);
  if (target === undefined) throw new Error(`no ${nodeId}`);
  return fieldsFor(target, {
    library: siteLibrary,
    theme: site.theme,
    breakpoint: "desktop",
    advanced: false,
    anchorProblem: () => undefined,
    appearanceOnly: false,
  }).map((field) => field.name);
}

describe("fieldsFor in a Blog's design (#1541)", () => {
  it("offers a picture's link in a post's own body, and not in the design every post shares", () => {
    const site = siteWithPost();

    expect(shown(site, "in-post")).toContain("link");
    expect(shown(site, "in-design")).not.toContain("link");
    // The rest of it is the same: Open larger is offered in both.
    expect(shown(site, "in-design")).toContain("enlarge");
  });

  it("offers Open larger on a design's picture that carries a link anyway, which no post draws", () => {
    const site = siteWithPost();
    const linked = site.collections[BLOG]?.design.before[0];
    if (linked === undefined) throw new Error("no design picture");
    // As a paste from a page, an AI app or an older file can leave it.
    linked.props.link = { kind: "url", href: "https://example.com" };

    // In the post's own body, a link hides Open larger, as anywhere else.
    const own = site.pages[POST];
    if (own?.kind !== "page") throw new Error("no post");
    const body = own.doc.content[0];
    if (body === undefined) throw new Error("no post picture");
    body.props.link = { kind: "url", href: "https://example.com" };

    expect(shown(site, "in-design")).toContain("enlarge");
    expect(shown(site, "in-design")).not.toContain("link");
    expect(shown(site, "in-post")).not.toContain("enlarge");
    expect(shown(site, "in-post")).toContain("link");
  });
});

describe("what the panel draws again for (R9)", () => {
  it("is another element of the same id and values, kept on another page (#3225)", () => {
    // As two pages made from one template have, where Undo goes straight from one to the other.
    const site = siteWithPost();
    site.pages[site.homePageId]?.doc.content.push(picture("in-post"));
    const at = (pageId: PageId) => panelSlice(site, siteLibrary, { pageId, nodeId: "in-post" });

    expect(sameSlice(at(POST), at(POST), siteLibrary)).toBe(true);
    expect(sameSlice(at(POST), at(site.homePageId), siteLibrary)).toBe(false);
  });
});

describe("fieldsFor's help lines (#1945)", () => {
  /** The help of the field `name` of the home page's first section, in `library`. */
  const help = (name: string, advanced: boolean, library = siteLibrary) => {
    const site = starterSite();
    const section = site.pages[site.homePageId]?.doc.content[0];
    if (section === undefined) throw new Error("no section");
    const target = fieldTarget(site, library, site.homePageId, section.props.id as string);
    if (target === undefined) throw new Error("no target");
    const options = { library, theme: site.theme, breakpoint: "desktop" as const };
    return fieldsFor(target, {
      ...options,
      advanced,
      anchorProblem: () => undefined,
      appearanceOnly: false,
    }).find((field) => field.name === name)?.help;
  };

  it("says a space's px range in Advanced mode, once for every side, and not in Simple", () => {
    expect(help("padding", true)).toBe(
      "Space between the section's edges and its content (padding); in px, 0 to 400",
    );
    expect(help("margin", true)).toBe("Space above and below it (margin); in px, 0 to 400");
    expect(help("padding", false)).toBe(
      "Space between the section's edges and its content (padding)",
    );
  });

  it("says a list's, as any field's (#1573)", () => {
    const site = starterSite();
    const type = site.pages[site.homePageId]?.doc.content[0]?.type ?? "";
    const section = siteLibrary.components[type];
    const phrases = siteLibrary.components.ScrollingText?.fields.phrases;
    if (section === undefined || phrases?.help === undefined) throw new Error("no such field");
    const fields = { ...section.fields, phrases };
    const components = { ...siteLibrary.components, [type]: { ...section, fields } };
    expect(help("phrases", false, { components })).toBe(phrases.help);
  });

  it("says the px range alone in Advanced mode for a space with no help line of its own", () => {
    const site = starterSite();
    const type = site.pages[site.homePageId]?.doc.content[0]?.type ?? "";
    const section = siteLibrary.components[type];
    if (section === undefined) throw new Error("no section component");
    // The section's padding as a component might have it: with no help line.
    const padding = section.fields.padding;
    if (padding === undefined) throw new Error("no padding");
    const { help: _help, ...withoutHelp } = padding;
    const library = {
      components: {
        ...siteLibrary.components,
        [type]: { ...section, fields: { ...section.fields, padding: withoutHelp } },
      },
    };

    expect(help("padding", true, library)).toBe("In px, 0 to 400");
    expect(help("padding", false, library)).toBeUndefined();
  });
});

describe("fieldsFor a site's own component (#2853)", () => {
  const CARD = testComponent("pricecard0000000", {
    label: "Price card",
    // Each kind of field one can have.
    fields: {
      title: { kind: "text", label: "Title" },
      sale: { kind: "toggle", label: "On sale" },
      tone: { kind: "select", label: "Tone", options: [{ label: "Plain", value: "plain" }] },
      size: { kind: "slider", label: "Size", steps: [{ label: "Small", value: "s" }] },
      blurb: { kind: "richtext", label: "Description" },
      photo: { kind: "media", label: "Photo" },
      more: { kind: "link", label: "More" },
      prices: {
        kind: "list",
        label: "Prices",
        itemLabel: "Price",
        fields: { name: { kind: "text", label: "Name" } },
        defaults: {},
      },
    },
    defaults: {},
  });

  const drawn = (nodes: readonly NodeDoc[], id: string) => {
    const site = starterSite();
    site.components[CARD.id] = CARD;
    const home = site.pages[site.homePageId];
    home?.doc.content.push(...nodes);
    const library = withStoredComponents(siteLibrary, Object.values(site.components));
    const target = fieldTarget(site, library, site.homePageId, id);
    if (target === undefined) throw new Error("not on the page");
    return fieldsFor(target, {
      library,
      theme: site.theme,
      breakpoint: "desktop",
      advanced: true,
      anchorProblem: () => undefined,
      appearanceOnly: false,
    });
  };

  it("draws a field for every kind it can have, its rich text among them", () => {
    const fields = drawn([testNode(CARD.type, "card", {})], "card");
    const names = fields.map((field) => field.name);
    for (const name of Object.keys(CARD.descriptor.fields)) expect(names).toContain(name);
    // With its words, on the Content tab.
    expect(fields.find((field) => field.name === "blurb")).toMatchObject({
      kind: "richtext",
      group: "content",
    });
    const kinds = Object.values(CARD.descriptor.fields).map((field) => field.kind);
    expect(new Set(kinds)).toEqual(new Set(Object.keys(DEFINED_FIELD_OPTIONS)));
  });

  it("draws, of Webforge's own, only the rich text an item hides while it's closed (#3043)", () => {
    const own = Object.entries(siteLibrary.components).filter(([, component]) =>
      Object.values(component.fields).some((field) => field.kind === "richtext"),
    );
    // The canvas edits the rest.
    expect(own.length).toBeGreaterThan(2);
    const shown = own.flatMap(([type]) => {
      const fields = drawn([testNode(type, "it", {})], "it");
      // Straight under its question or title.
      return fields.flatMap((field, index) =>
        field.kind === "richtext" ? [`${type}: ${fields[index - 1]?.name}, ${field.name}`] : [],
      );
    });
    expect(shown).toEqual(["FaqItem: question, answer", "AccordionItem: title, text"]);
  });

  it.each(["accordion", "columns", "open"])(
    "draws a question's answer in the FAQ's %s layout, starting open or not",
    (variant) => {
      for (const openFirst of ["none", "first"]) {
        const question = testNode("FaqItem", "q", { question: "Parking?", answer: "<p>Yes</p>" });
        const names = drawn(
          [testNode("Faq", "faq", { variant, openFirst, items: [question] })],
          "q",
        );
        expect(names.map((field) => field.name)).toContain("answer");
      }
    },
  );
});
