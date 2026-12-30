import { ownDrawingKey, type SnapshotComponent } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { CATALOGUE, catalogueWith } from "./catalogue-data.js";
import { catalogueOf } from "./catalogue-of.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import {
  behavioursUsedBy,
  documentsLinkedBy,
  mediaUsedBy,
  renderNodesToHtml,
} from "./render-static.js";
import { withStoredComponents } from "./stored-component.js";
import { drawnForBuild } from "./stored-data.js";

/** A site's own section, a price card, `descriptor` over its own (C1). */
const component = (id: string, descriptor: Partial<SnapshotComponent["descriptor"]> = {}) =>
  testComponent(id, {
    label: "Price card",
    place: "section",
    category: "My components",
    fields: {
      title: { kind: "text", label: "Title" },
      size: {
        kind: "select",
        label: "Size",
        options: [
          { label: "Small", value: "sm" },
          { label: "Large", value: "lg" },
        ],
      },
      blurb: { kind: "richtext", label: "Blurb" },
    },
    defaults: { title: "Our price", size: "lg", blurb: "<p>Hello</p>" },
    ...descriptor,
  });

const priceCard = component("pricecard0000000");

describe("a site's own components in its list (C1, ADR 0028 point 4)", () => {
  it("calls one whose name can't be seen Untitled, by its place (#2165)", () => {
    const labelOf = (place: "section" | "element") => {
      const own = component("unseen0000000000", { label: "\u200B\u3164", place });
      return withStoredComponents(siteLibrary, [own]).components[own.type]?.label;
    };
    expect([labelOf("section"), labelOf("element")]).toEqual([
      "Untitled section",
      "Untitled element",
    ]);
  });

  it("adds each as its descriptor says, by its type", () => {
    const list = withStoredComponents(siteLibrary, [priceCard]);
    const def = list.components["custom:pricecard0000000"];

    expect(def?.label).toBe("Price card");
    expect(def?.place).toBe("section");
    expect(def?.category).toBe("My components");
    expect(Object.keys(def?.fields ?? {})).toEqual(["title", "size", "blurb"]);
    expect(def?.stored).toEqual({ id: "pricecard0000000", contract: 1 });
  });

  it("puts an element of its own in every slot that takes elements, after Webforge's", () => {
    const badge = (id: string) => component(id, { place: "element" });
    const list = withStoredComponents(siteLibrary, [
      badge("badge10000000000"),
      priceCard,
      badge("badge20000000000"),
    ]);
    const allowed = Object.values(list.components).flatMap((def) =>
      Object.values(def.fields).flatMap((field) =>
        field.kind === "slot" && field.accepts === "element" ? [field.allow ?? []] : [],
      ),
    );

    expect(allowed.length).toBeGreaterThan(0);
    for (const allow of allowed) {
      // Its sections go on the page itself, never in a slot.
      expect(allow.slice(-2)).toEqual(["custom:badge10000000000", "custom:badge20000000000"]);
      expect(allow).not.toContain("custom:pricecard0000000");
    }
  });

  it("names a list by its components' ids and what they are, alike in any order", () => {
    const one = withStoredComponents(siteLibrary, [priceCard, component("own2000000000000")]);
    const other = withStoredComponents(siteLibrary, [component("own2000000000000"), priceCard]);

    expect(one.key).toMatch(/^own:\[\["own2000000000000",\{.*\["pricecard0000000",\{/);
    expect(other.key).toBe(one.key);
    // Renamed, it's another list: a page's report, kept under the key, names it as it is now.
    const renamed = withStoredComponents(siteLibrary, [
      component("pricecard0000000", { label: "Price list" }),
      component("own2000000000000"),
    ]);
    expect(renamed.key).not.toBe(one.key);
  });

  it("keeps a default only where its field can hold it, rich text cleaned", () => {
    const def = withStoredComponents(siteLibrary, [
      component("pricecard0000000", {
        defaults: {
          title: 42,
          size: "lg",
          blurb: `<p onclick="steal()">Hi</p><script>steal()</script>`,
        },
      }),
    ]).components["custom:pricecard0000000"];

    expect(def?.defaults).toEqual({ size: "lg", blurb: "<p>Hi</p>" });
  });

  it("keeps a list's default only if each item holds the list's own fields, never props", () => {
    const rows = {
      kind: "list" as const,
      label: "Rows",
      itemLabel: "Row",
      fields: { caption: { kind: "text" as const, label: "Caption" } },
      defaults: {},
    };
    const kept = (value: unknown) =>
      withStoredComponents(siteLibrary, [
        component("pricecard0000000", { fields: { rows }, defaults: { rows: value } }),
      ]).components["custom:pricecard0000000"]?.defaults;

    // A page holding an item with `props` wouldn't open (R14): the default never reaches one.
    expect(kept([{ id: "a", props: "x" }])).toEqual({});
    expect(kept([{ id: "a", type: "Heading" }])).toEqual({});
    expect(kept([{ id: "a", caption: "One" }])).toEqual({ rows: [{ id: "a", caption: "One" }] });
  });

  it("keeps a list's own default for an item's field only where that field can hold it", () => {
    const rows = {
      kind: "list" as const,
      label: "Rows",
      itemLabel: "Row",
      fields: {
        caption: { kind: "text" as const, label: "Caption" },
        size: {
          kind: "select" as const,
          label: "Size",
          options: [{ label: "Small", value: "sm" }],
        },
      },
      defaults: { caption: 42, size: "sm" },
    };
    const def = withStoredComponents(siteLibrary, [
      component("pricecard0000000", { fields: { rows }, defaults: {} }),
    ]).components["custom:pricecard0000000"];

    // Add item copies a list's defaults into each item: a number in a text field never gets there.
    const field = def?.fields.rows;
    expect(field?.kind === "list" ? field.defaults : undefined).toEqual({ size: "sm" });
  });

  it("cleans the rich text of a list's defaults, and of its default items' (#2942)", () => {
    const unsafe = '<p onclick="steal()">Hi</p><script>steal()</script>';
    const def = withStoredComponents(siteLibrary, [
      component("pricecard0000000", {
        fields: {
          rows: {
            kind: "list",
            label: "Rows",
            itemLabel: "Row",
            fields: {
              name: { kind: "text", label: "Name" },
              bio: { kind: "richtext", label: "Bio" },
            },
            defaults: { name: unsafe, bio: unsafe },
          },
        },
        defaults: { rows: [{ id: "a", name: unsafe, bio: unsafe }] },
      }),
    ]).components["custom:pricecard0000000"];

    const field = def?.fields.rows;
    const cleaned = { name: unsafe, bio: "<p>Hi</p>" };
    expect(field?.kind === "list" ? field.defaults : undefined).toEqual(cleaned);
    expect(def?.defaults.rows).toEqual([{ id: "a", ...cleaned }]);
  });

  it("asks a page for the pictures and documents of the items it draws, and no others (#2942)", () => {
    const rows = {
      kind: "list",
      label: "Rows",
      itemLabel: "Row",
      fields: {
        photo: { kind: "media", label: "Photo" },
        more: { kind: "link", label: "More" },
        bio: { kind: "richtext", label: "Bio" },
      },
      defaults: {},
    } as const;
    const list = withStoredComponents(siteLibrary, [
      component("pricecard0000000", { fields: { rows }, defaults: {} }),
    ]);
    const item = (id: string) => ({
      id,
      photo: { mediaId: `${id}-photo` },
      more: { kind: "file", mediaId: `${id}-menu` },
      bio: `<p><a href="webforge:file/${id}-prices">Prices</a></p>`,
    });
    const blank = Array.from({ length: 98 }, (_, id) => ({ id: `n${id}` }));
    const nodes = [
      {
        type: "custom:pricecard0000000",
        props: { id: "p", rows: [item("a"), ...blank, item("b"), item("past")] },
      },
    ] as never;

    expect([...mediaUsedBy(nodes, list)]).toEqual(["a-photo", "b-photo"]);
    expect([...documentsLinkedBy(nodes, list)]).toEqual([
      "a-menu",
      "a-prices",
      "b-menu",
      "b-prices",
    ]);

    const asked: string[] = [];
    renderNodesToHtml(nodes, list, {
      ...EDITOR_RENDER_CONTEXT,
      image: (id) => {
        asked.push(id);
        return null;
      },
    });
    expect(new Set(asked)).toEqual(new Set(["a-photo", "b-photo"]));
  });

  it("sets a field per device only where Webforge's own components may, so rich text never is", () => {
    const perDevice = {
      $responsive: { desktop: "<p>Hi</p>", mobile: "<p>Hi<script>x()</script></p>" },
    };
    const def = withStoredComponents(siteLibrary, [
      component("pricecard0000000", {
        fields: {
          blurb: { kind: "richtext", label: "Blurb", responsive: true },
          size: {
            kind: "select",
            label: "Size",
            responsive: true,
            options: [{ label: "Small", value: "sm" }],
          },
        },
        defaults: { blurb: perDevice, size: { $responsive: { desktop: "sm" } } },
      }),
    ]).components["custom:pricecard0000000"];

    expect(def?.fields.blurb?.responsive).toBeUndefined();
    expect(def?.fields.size?.responsive).toBe(true);
    // A site's own rich text is the same on every device, as a component's is: a default set per
    // device doesn't fit it, so it never reaches a page.
    expect(def?.defaults).toEqual({ size: { $responsive: { desktop: "sm" } } });
  });

  it("leaves out a field's options only Webforge's own components set", () => {
    const def = withStoredComponents(siteLibrary, [
      component("pricecard0000000", {
        fields: {
          title: {
            kind: "text",
            label: "Title",
            bindable: ["businessName"],
            alsoCalled: "heading",
            inDialog: true,
            optionGroup: { id: "g", label: "Group" },
            unset: "x",
            help: "Its title",
          },
          rows: {
            kind: "list",
            label: "Rows",
            itemLabel: "Row",
            fields: {
              text: {
                kind: "text",
                label: "Text",
                responsive: true,
                inDialog: true,
                sensitive: true,
              },
            },
            defaults: {},
          },
        },
        defaults: {},
      }),
    ]).components["custom:pricecard0000000"];

    expect(def?.fields.title).toEqual({ kind: "text", label: "Title", help: "Its title" });
    expect(def?.fields.rows).toEqual({
      kind: "list",
      label: "Rows",
      itemLabel: "Row",
      fields: { text: { kind: "text", label: "Text" } },
      defaults: {},
    });
  });

  it("is left out where it's placed", () => {
    const list = withStoredComponents(siteLibrary, [priceCard]);
    const html = renderNodesToHtml(
      [{ type: "custom:pricecard0000000", props: { id: "p", title: "Ours" } }],
      list,
      EDITOR_RENDER_CONTEXT,
    );

    expect(html).toBe("");
  });
});

describe("main's catalogue of a site's own components (C1)", () => {
  it("is Webforge's own for a site with none", () => {
    expect(catalogueWith([])).toBe(CATALOGUE);
  });

  it("agrees with the editor's catalogue of the same components", () => {
    const components = [
      priceCard,
      component("own2000000000000", {
        label: "Badge",
        place: "element",
        category: undefined,
        fields: { caption: { kind: "text", label: "Caption" } },
        defaults: {},
      }),
    ];

    expect(catalogueWith(components)).toEqual(
      catalogueOf(withStoredComponents(siteLibrary, components)),
    );
  });
});

describe("Webforge's scripts a site's own component asks for (#2164)", () => {
  const card = component("pricecard0000000", {
    fields: { title: { kind: "text", label: "Title" }, photo: { kind: "media", label: "Photo" } },
    defaults: { title: "Our price" },
  });
  const LARGER = '<img data-wf-field="photo" data-wf-behaviour="lightbox">';
  const photo = { mediaId: "cake" };

  /** The scripts a website of one card with `props` has, when the card drew `html`. */
  const scripts = (html: string, props: Readonly<Record<string, unknown>> = { photo }) => {
    // By the values stored: its title is the default, which the drawing's name doesn't have.
    const drawings = drawnForBuild({ [ownDrawingKey(card, props)]: { html } });
    const library = withStoredComponents(siteLibrary, [card], drawings);
    return behavioursUsedBy([{ type: card.type, props: { id: "one", ...props } }], library);
  };

  it("are those of what it shows", () => {
    expect(scripts(`<p>Hi</p>${LARGER}`)).toEqual(["lightbox"]);
    expect(scripts('<p>Hi</p><img data-wf-field="photo">')).toEqual([]);
  });

  it("aren't those of a picture that isn't chosen, is in a link or is in a button left out", () => {
    expect(scripts(`<p>Hi</p>${LARGER}`, {})).toEqual([]);
    expect(scripts(`<p>Hi</p><a href="#more">${LARGER}</a>`)).toEqual([]);
    expect(scripts(`<p>Hi</p><button>${LARGER}</button>`)).toEqual([]);
  });

  it("are none for one left out of the website, or not drawn yet", () => {
    expect(scripts(`${LARGER}<li>Hi</li>`)).toEqual([]);
    // Too much for one element, once its pictures are in it.
    expect(scripts(LARGER.repeat(1_000))).toEqual([]);
    const undrawn = withStoredComponents(siteLibrary, [card], () => () => undefined);
    expect(behavioursUsedBy([{ type: card.type, props: { id: "one", photo } }], undrawn)).toEqual(
      [],
    );
  });
});
