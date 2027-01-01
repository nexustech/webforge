import { CARD_TURN_COLORS, type NodeDoc, TURNED_CARD_CLASS } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { turningCardsComponents } from "./card-colours.example.js";
import { siteLibrary } from "./catalogue/index.js";
import { CATALOGUE } from "./catalogue-data.js";
import { catalogueOf } from "./catalogue-of.js";
import { defineComponent, withComponents } from "./define.js";
import { type OwnSurface, ownSurfaceOf } from "./own-surface.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";

const card = (id: string, props: Readonly<Record<string, unknown>> = {}) =>
  testNode("Card", id, props);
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
    return typeof own === "object" && "ground" in own ? own.ground : own;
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
    return typeof own === "object" && "ground" in own ? own.ground : "base-100";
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
      // Every other choice it has, one at a time, in each layout: none may change its ground unsaid.
      for (const [name, field] of Object.entries(def.fields)) {
        if (field.kind !== "select" && field.kind !== "toggle") continue;
        const choices = field.kind === "toggle" ? [true, false] : choicesOf(name);
        for (const variant of choicesOf("variant")) {
          for (const choice of choices) {
            const values = { ...(variant === undefined ? {} : { variant }), [name]: choice };
            const drawn = def.sectionGround({ ...def.defaults, ...values }) ?? "base-100";
            expect(groundOf(type, values), `${type} ${JSON.stringify(values)}`).toBe(drawn);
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

describe("the cards that say they take turns (#1641)", () => {
  it("are the ones drawn taking one, in each layout of what holds them and each choice of theirs", () => {
    const library = withComponents(siteLibrary, turningCardsComponents);
    const catalogue = catalogueOf(library);
    const facts = {
      componentOf: (type: string) => catalogue[type],
      valuesOf: (node: NodeDoc) => node.props,
    };
    // Its own settings: the Appearance group's (`look…`) every kind has, and none says how it's laid out.
    const choices = (type: string): Readonly<Record<string, unknown>>[] =>
      Object.entries(library.components[type]?.fields ?? {}).flatMap(([name, field]) => {
        const values: readonly unknown[] =
          field.kind === "toggle"
            ? [true, false]
            : field.kind === "select" && !name.startsWith("look")
              ? field.options.map(({ value }) => value)
              : [];
        return values.map((value) => ({ [name]: value }));
      });
    let turned = 0;
    for (const [type, def] of Object.entries(library.components)) {
      for (const [slot, field] of Object.entries(def.fields)) {
        if (field.kind !== "slot") continue;
        for (const held of field.allow ?? []) {
          const card = library.components[held];
          if (card?.place !== "child") continue;
          /** Whether a card with `ofCard` takes a turn in a row with `ofRow`: as said, and drawn. */
          const takesTurn = (
            ofRow: Readonly<Record<string, unknown>>,
            ofCard: Readonly<Record<string, unknown>>,
          ) => {
            const child = testNode(held, "held", { ...card.defaults, ...ofCard });
            const row = testNode(type, "row", { ...def.defaults, ...ofRow, [slot]: [child] });
            const own = ownSurfaceOf(facts, child, row);
            const says =
              typeof own === "object" && "ground" in own && own.ground === CARD_TURN_COLORS[0];
            const html = renderNodesToHtml([row], library, EDITOR_RENDER_CONTEXT);
            const what = `${held} ${JSON.stringify(ofCard)} in ${type} ${JSON.stringify(ofRow)}`;
            expect(html.includes(TURNED_CARD_CLASS), what).toBe(says);
            return says;
          };
          // Each choice of the card's only where it takes one, which few rows' settings have it do.
          // Taking turns in each of its layouts too, as it isn't the first of every row's.
          const turning = { cardColors: "turns" };
          const layouts = choices(type).filter((each) => Object.hasOwn(each, "variant"));
          const inLayouts = Object.hasOwn(def.fields, "cardColors")
            ? layouts.map((layout) => ({ ...layout, ...turning }))
            : [];
          for (const ofRow of [{}, ...choices(type), ...inLayouts]) {
            if (!takesTurn(ofRow, {})) continue;
            turned += 1;
            if (Object.keys(ofRow).some((name) => !["variant", "cardColors"].includes(name))) {
              continue;
            }
            for (const ofCard of choices(held)) takesTurn(ofRow, ofCard);
          }
        }
      }
    }
    expect(turned).toBeGreaterThan(0);
  });
});

describe("the children that say they fill a box (#3026)", () => {
  /** The classes of the boxes in `html` that give their text the page's colour, but for controls. */
  const boxesIn = (html: string) =>
    [...html.matchAll(/<(?!input|select|textarea)[a-z]+[^>]* ?class="([^"]*)"/g)]
      .map(([, classes = ""]) => classes.split(" "))
      .filter((names) => names.includes("text-base-content") && !names.includes("modal-box"));

  it("are the ones drawn in one, in each layout of what holds them, over a dark picture", () => {
    const facts = {
      componentOf: (type: string) => siteLibrary.components[type],
      valuesOf: (node: NodeDoc) => node.props,
    };
    const dark = { backgroundImage: { mediaId: "shop" }, overlayColor: "neutral" };
    const boxed = new Set<string>();
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      // The Footer is drawn on a surface itself, under its columns.
      if (def.place === "layout") continue;
      for (const [slot, field] of Object.entries(def.fields)) {
        if (field.kind !== "slot") continue;
        for (const held of field.allow ?? []) {
          const card = siteLibrary.components[held];
          if (card?.place !== "child") continue;
          const choices = (of: typeof def): Readonly<Record<string, unknown>>[] => [
            {},
            ...Object.entries(of.fields).flatMap(([name, each]) => {
              const values: readonly unknown[] =
                each.kind === "toggle"
                  ? [true, false]
                  : each.kind === "select" && !name.startsWith("look") && name !== "colors"
                    ? // A rating's choices differ only in how many stars are filled.
                      each.options
                        .map(({ value }) => value)
                        .slice(0, of.ratings?.includes(name) ? 2 : undefined)
                    : [];
              return values.map((value) => ({ [name]: value }));
            }),
          ];
          // Each of the row's other choices in each of its layouts too: Lines takes the box away in all.
          const rowChoices = choices(def);
          const layouts = rowChoices.filter((each) => Object.hasOwn(each, "variant"));
          const pairs = layouts.flatMap((layout) =>
            rowChoices
              .filter((each) => Object.keys(each).some((name) => name !== "variant"))
              .map((each) => ({ ...layout, ...each })),
          );
          // Only for a card that says it fills one: hundreds more are drawn for nothing.
          const rows = card.ownSurface === undefined ? rowChoices : [...rowChoices, ...pairs];
          for (const ofRow of rows) {
            // Each choice of the card's in each layout, and its defaults with the row's others.
            const inLayout = Object.keys(ofRow).every((name) => name === "variant");
            for (const ofCard of inLayout ? choices(card) : [{}]) {
              const child = testNode(held, "held", { ...card.defaults, ...ofCard });
              const values = { ...def.defaults, ...ofRow, [slot]: [child] };
              const row = testNode(
                type,
                "row",
                def.place === "section" ? { ...values, ...dark } : values,
              );
              const page =
                def.place === "section"
                  ? row
                  : testNode("Section", "s", { ...dark, content: [row] });
              const own = ownSurfaceOf(facts, child, row);
              // A plan in the other palette is filled with that one's page.
              const box =
                own === "flipped"
                  ? "base-100"
                  : typeof own === "object" && "box" in own
                    ? own.box
                    : undefined;
              const [drawn] = boxesIn(
                renderNodesToHtml([page], siteLibrary, EDITOR_RENDER_CONTEXT),
              );
              const what = `${held} ${JSON.stringify(ofCard)} in ${type} ${JSON.stringify(ofRow)}`;
              expect(
                drawn === undefined
                  ? undefined
                  : drawn.includes("wf-card")
                    ? "card"
                    : drawn.find((name) => name.startsWith("bg-"))?.slice("bg-".length),
                what,
              ).toBe(box);
              if (typeof own === "object" && "box" in own) boxed.add(held);
            }
          }
        }
      }
    }
    expect([...boxed].sort()).toEqual([
      "AccordionItem",
      "FaqItem",
      "Feature",
      "PricingPlan",
      "Stat",
      "Step",
      "TeamMember",
      "Testimonial",
    ]);
  });
});
