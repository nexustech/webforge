import { CARD_TURNS_CLASS, type NodeDoc, TURNED_CARD_CLASS } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { fieldsHiddenBy } from "./component-def.js";
import { openWindow } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";

// Every section's *Card colours* (#1571), and a List's *Tag colours* (#1574): which layouts take
// them, and what's drawn on the row and its cards.

/** Each section with the setting, and the layouts that draw cards to colour. */
const SECTIONS = {
  Features: ["cards"],
  Stats: ["cards"],
  Pricing: ["cards"],
  Steps: ["cards"],
  Testimonials: ["cards", "wall"],
} as const;

const SECTION_TYPES = Object.keys(SECTIONS) as readonly (keyof typeof SECTIONS)[];

const defaultsOf = (type: string) => siteLibrary.components[type]?.defaults ?? {};
const layoutsOf = (type: string): readonly string[] => {
  const variant = siteLibrary.components[type]?.fields.variant;
  return variant?.kind === "select" ? variant.options.map(({ value }) => value) : [];
};

/** `type` as placed, with `props`, drawn: its row, and the cards in it. */
function drawn(type: string, props: Readonly<Record<string, unknown>>) {
  const { document } = openWindow();
  const root = document.createElement("div");
  const node: NodeDoc = testNode(type, "it", { ...defaultsOf(type), ...props });
  root.innerHTML = renderNodesToHtml([node], siteLibrary, EDITOR_RENDER_CONTEXT);
  return {
    row: root.querySelector(`.${CARD_TURNS_CLASS}`),
    cards: [...root.querySelectorAll(`.${TURNED_CARD_CLASS}`)],
    html: root.innerHTML,
  };
}

describe("Card colours (#1571)", () => {
  it("is on the sections with cards, the same setting, off to start with", () => {
    const having = Object.entries(siteLibrary.components).flatMap(([type, def]) =>
      def.fields.cardColors === undefined ? [] : [type],
    );
    expect(having.sort()).toEqual([...SECTION_TYPES].sort());
    for (const type of having) {
      expect(defaultsOf(type).cardColors, type).toBeUndefined();
      expect(siteLibrary.components[type]?.fields.cardColors, type).toMatchObject({
        label: "Card colours",
        group: "style",
        options: [
          { label: "Same", value: "same" },
          { label: "Take turns", value: "turns" },
        ],
      });
    }
  });

  it.each(SECTION_TYPES)("shows in %s's card layouts alone, and draws there alone", (type) => {
    const def = siteLibrary.components[type];
    const withCards: readonly string[] = SECTIONS[type];
    for (const variant of layoutsOf(type)) {
      const isCards = withCards.includes(variant);
      const shown =
        def !== undefined && !fieldsHiddenBy(def, { ...def.defaults, variant }).has("cardColors");
      expect(shown, variant).toBe(isCards);

      const turning = drawn(type, { variant, cardColors: "turns" });
      expect(turning.row !== null, variant).toBe(isCards);
      expect(turning.cards.length > 0, variant).toBe(isCards);
      // The stylesheet counts the row's own children.
      for (const card of turning.cards) expect(card.parentElement).toBe(turning.row);

      const same = drawn(type, { variant });
      expect(same.row).toBeNull();
      expect(drawn(type, { variant, cardColors: "same" }).html).toBe(same.html);
    }
  });

  it("leaves a highlighted plan its own style, in either of them, and turns the others", () => {
    const items = ["a", "b", "c"].map((id) =>
      testNode("PricingPlan", id, { ...defaultsOf("PricingPlan"), featured: id === "b" }),
    );
    for (const highlightStyle of ["outlined", "reversed"]) {
      const { row, cards, html } = drawn("Pricing", { items, highlightStyle, cardColors: "turns" });
      expect(cards).toHaveLength(2);
      expect([...(row?.children ?? [])].map((each) => cards.includes(each))).toEqual([
        true,
        false,
        true,
      ]);
      // As it's drawn without the setting.
      const plan = /<div class="site-pricing-plan[^>]*data-featured=""[^>]*>/;
      const plain = drawn("Pricing", { items, highlightStyle }).html;
      expect(plan.exec(html)?.[0]).toBeDefined();
      expect(plan.exec(html)?.[0]).toBe(plan.exec(plain)?.[0]);
    }
  });

  it("has no filled button on a turned card, whose own colour it could be", () => {
    for (const type of SECTION_TYPES) {
      for (const variant of SECTIONS[type]) {
        for (const card of drawn(type, { variant, cardColors: "turns" }).cards) {
          const buttons = [...card.querySelectorAll(".btn")];
          expect(
            buttons.filter((each) => !each.classList.contains("btn-outline")),
            type,
          ).toEqual([]);
        }
      }
    }
  });
});

describe("Tag colours (#1574)", () => {
  const list = (props: Readonly<Record<string, unknown>>) => drawn("List", props);

  it("shows for tags alone, and colours them alone", () => {
    const def = siteLibrary.components.List;
    for (const style of ["bullets", "numbers", "plain", "tags"]) {
      const isTags = style === "tags";
      const shown =
        def !== undefined && !fieldsHiddenBy(def, { ...def.defaults, style }).has("tagColors");
      expect(shown, style).toBe(isTags);
      const { row, cards } = list({ style, tagColors: "turns" });
      expect(cards, style).toHaveLength(isTags ? 3 : 0);
      for (const tag of cards) expect(tag.parentElement).toBe(row);
    }
    expect(list({ style: "tags", tagColors: "same" }).html).toBe(list({ style: "tags" }).html);
  });
});
