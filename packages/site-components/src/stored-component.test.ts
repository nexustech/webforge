import type { SnapshotComponent } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { CATALOGUE, catalogueWith } from "./catalogue-data.js";
import { catalogueOf } from "./catalogue-of.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import { drawableIn, withStoredComponents } from "./stored-component.js";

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
  it("adds each as its descriptor says, by its type, which nothing draws yet", () => {
    const list = withStoredComponents(siteLibrary, [priceCard]);
    const def = list.components["custom:pricecard0000000"];

    expect(def?.label).toBe("Price card");
    expect(def?.place).toBe("section");
    expect(def?.category).toBe("My components");
    expect(Object.keys(def?.fields ?? {})).toEqual(["title", "size", "blurb"]);
    expect(def?.stored).toEqual({ id: "pricecard0000000", contract: 1 });
    expect(drawableIn(list, "custom:pricecard0000000")).toBe(false);
    expect(drawableIn(list, "Hero")).toBe(true);
    expect(drawableIn(list, "Unknown")).toBe(false);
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

  it("names a list by its components' ids and names, alike in any order", () => {
    const one = withStoredComponents(siteLibrary, [priceCard, component("own2000000000000")]);
    const other = withStoredComponents(siteLibrary, [component("own2000000000000"), priceCard]);

    expect(one.key).toBe(
      'own:[["own2000000000000","Price card"],["pricecard0000000","Price card"]]',
    );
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
            fields: { text: { kind: "text", label: "Text", responsive: true, inDialog: true } },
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

  it("is left out where it's placed, and the build told of it", () => {
    const list = withStoredComponents(siteLibrary, [priceCard]);
    const told: string[] = [];
    const html = renderNodesToHtml(
      [{ type: "custom:pricecard0000000", props: { id: "p", title: "Ours" } }],
      list,
      EDITOR_RENDER_CONTEXT,
      { onUnknown: (node) => told.push(node.type) },
    );

    expect(html).toBe("");
    expect(told).toEqual(["custom:pricecard0000000"]);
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
