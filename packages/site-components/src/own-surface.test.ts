import { CARD_TURN_COLORS, type NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { CATALOGUE } from "./catalogue-data.js";
import { defineComponent } from "./define.js";
import { type OwnSurface, ownSurfaceOf } from "./own-surface.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";

const card = (id: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc => ({
  type: "Card",
  props: { id, ...props },
});
const OWN: readonly OwnSurface[] = [
  { draws: "flipped", when: { featured: true } },
  { draws: "turns", whenParent: { variant: "cards" } },
];
const facts = {
  componentOf: (type: string) =>
    type === "Card"
      ? { ownSurface: OWN, defaults: { featured: false } }
      : type === "Row"
        ? { defaults: { variant: "cards" } }
        : undefined,
  valuesOf: (node: NodeDoc) => node.props,
};
/** What each card of a row with `cards` draws on. */
const drawn = (cards: readonly NodeDoc[], row: Readonly<Record<string, unknown>> = {}) => {
  const parent: NodeDoc = {
    type: "Row",
    props: { id: "row", title: "Cards", items: cards, ...row },
  };
  return cards.map((each) => {
    const own = ownSurfaceOf(facts, each, parent);
    return typeof own === "object" ? own.ground : own;
  });
};

describe("ownSurfaceOf (#1641)", () => {
  it("is each turning card's colour, by its place in the row, round and round", () => {
    const [first, second, third] = CARD_TURN_COLORS;
    expect(drawn(["a", "b", "c", "d"].map((id) => card(id)))).toEqual([
      first,
      second,
      third,
      first,
    ]);
  });

  it("counts neither an unpublished card nor one drawn on its own surface", () => {
    expect(
      drawn([card("a"), card("b", { hidden: true }), card("c", { featured: true }), card("d")]),
    ).toEqual(["primary", "secondary", "flipped", "secondary"]);
  });

  it("is none in a layout that doesn't say so, or for a component that declares none", () => {
    expect(drawn([card("a")], { variant: "list" })).toEqual([undefined]);
    // Outside a parent, a card has no row to take turns in.
    expect(ownSurfaceOf(facts, card("a"), undefined)).toBeUndefined();
    expect(ownSurfaceOf(facts, { type: "Row", props: { id: "r" } }, undefined)).toBeUndefined();
    expect(ownSurfaceOf(facts, { type: "Gone", props: { id: "g" } }, undefined)).toBeUndefined();
  });
});

describe("a component's ownSurface (#1641)", () => {
  const define = (place: "child" | "element", ownSurface: readonly OwnSurface[]) => () =>
    defineComponent({
      label: "Card",
      icon: "star",
      place,
      fields: { featured: { kind: "toggle", label: "Featured" } },
      defaults: {},
      // As a component built from data could declare it: the types refuse a field it lacks.
      ownSurface: ownSurface as [],
      render: () => null,
    });

  it("names fields the component has, and a parent only where it has one of one kind", () => {
    expect(define("child", OWN)).not.toThrow();
    expect(define("child", [{ draws: "flipped", when: { star: true } }])).toThrow(
      '"star", which isn\'t a field',
    );
    for (const own of [
      { draws: "turns" },
      { draws: "flipped", whenParent: { variant: "cards" } },
    ] as const) {
      expect(define("element", [own])).toThrow("only a child has a parent of one kind");
    }
    expect(define("element", [{ draws: "flipped", when: { featured: true } }])).not.toThrow();
  });
});

describe("the grounds Webforge's own components declare (#2935)", () => {
  /** The colour `type` declares it draws on with `values`, the page's when it declares none. */
  const groundOf = (type: string, values: Readonly<Record<string, unknown>>) => {
    const own = ownSurfaceOf(
      { componentOf: (each) => CATALOGUE[each], valuesOf: (node) => node.props },
      { type, props: { id: "it", ...values } },
      undefined,
    );
    return typeof own === "object" ? own.ground : "base-100";
  };

  it("are what each section's frame draws, in every layout, colour setting and overlay colour", () => {
    let own = 0;
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      if (def.sectionGround === undefined) continue;
      const choicesOf = (name: string) => {
        const field = def.fields[name];
        return field?.kind === "select" ? field.options.map((option) => option.value) : [undefined];
      };
      for (const variant of choicesOf("variant")) {
        for (const colors of choicesOf("colors")) {
          for (const overlayColor of choicesOf("overlayColor")) {
            const values = Object.fromEntries(
              Object.entries({ variant, colors, overlayColor }).filter(
                ([, value]) => value !== undefined,
              ),
            );
            const drawn = def.sectionGround({ ...def.defaults, ...values }) ?? "base-100";
            expect(groundOf(type, values), `${type} ${JSON.stringify(values)}`).toBe(drawn);
            if (drawn !== "base-100") own += 1;
          }
        }
      }
      // Its own defaults, for one stored without those fields.
      expect(groundOf(type, {}), type).toBe(def.sectionGround(def.defaults) ?? "base-100");
    }
    expect(own).toBeGreaterThan(5);
  });

  it("is the Footer's own background, in each layout, with columns and without", () => {
    const { Footer } = siteLibrary.components;
    const variant = Footer?.fields.variant;
    const layouts = variant?.kind === "select" ? variant.options.map(({ value }) => value) : [];
    expect(layouts.length).toBeGreaterThan(1);
    const text = { type: "Text", props: { id: "text", text: "<p>Open late</p>" } };
    const column = { type: "FooterColumn", props: { id: "column", content: [text] } };
    for (const layout of layouts) {
      for (const columns of [[], [column]]) {
        const props = { ...Footer?.defaults, id: "footer", variant: layout, columns };
        const html = renderNodesToHtml(
          [{ type: "Footer", props }],
          siteLibrary,
          EDITOR_RENDER_CONTEXT,
        );
        const drawn = /<footer class="[^"]*\bbg-(base-\d00)\b/.exec(html)?.[1];
        expect(groundOf("Footer", { variant: layout })).toBe(drawn);
      }
    }
  });
});
