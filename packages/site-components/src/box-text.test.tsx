import type { NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { useBox } from "./box-text.js";
import { turningCardsComponents } from "./card-colours.example.js";
import { siteLibrary } from "./catalogue/index.js";
import { pageOf } from "./component-test-kit.test-helper.js";
import { createLibrary, defineComponent } from "./define.js";
import { defineSection } from "./frame.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import type { RenderContext } from "./schema.js";

// The text in a box over a section's own colour (#2965). What it looks like, in every theme, is
// e2e/export/box-text.spec.ts's.

/** A background image under a Neutral overlay, which gives the section Neutral's text colour. */
const NEUTRAL = { backgroundImage: { mediaId: "shop" }, overlayColor: "neutral" };

/** `type` with its defaults and `props`. */
const node = (type: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc => ({
  type,
  props: { ...siteLibrary.components[type]?.defaults, id: type, ...props },
});

const phoneOnly = (colour: string) => ({ $responsive: { mobile: colour, desktop: "default" } });

/** `nodes` as the export draws them, to query. */
const drawn = (nodes: readonly NodeDoc[], context: Partial<RenderContext> = {}) =>
  pageOf(renderNodesToHtml(nodes, siteLibrary, { ...EDITOR_RENDER_CONTEXT, ...context }));

/** The page's text colour's classes on what `selector` finds, one list for each. */
const textOf = (page: ReturnType<typeof drawn>, selector: string) =>
  [...page.querySelectorAll(selector)].map((element) =>
    [...element.classList].filter((name) => name.endsWith("text-base-content")),
  );

const EVERY_DEVICE = ["text-base-content"];
const TABLET_UP = ["md:text-base-content"];

/** Each box a component draws: the section that holds it, and how to find it. */
const BOXES: readonly (readonly [string, NodeDoc["props"], string])[] = [
  ["Faq", { id: "a" }, ".site-faq-item"],
  ["Features", { id: "b", variant: "cards" }, ".site-feature"],
  ["Stats", { id: "c", variant: "cards" }, ".site-stat"],
  ["Team", { id: "d", variant: "cards" }, ".site-team-member"],
  ["Testimonials", { id: "e", variant: "cards" }, ".site-testimonial"],
  ["Pricing", { id: "f", variant: "cards" }, ".site-pricing-plan[data-featured]"],
  ["Pricing", { id: "g", variant: "list" }, ".site-pricing-plan[data-featured]"],
  ["ContactForm", { id: "h" }, "input.input, textarea.textarea"],
  ["Newsletter", { id: "i" }, "input.input"],
  [
    "Gallery",
    {
      id: "k",
      images: [{ type: "GalleryImage", props: { id: "one", image: { mediaId: "shop" } } }],
    },
    ".modal-box",
  ],
  [
    "Section",
    {
      id: "j",
      content: [
        {
          type: "Form",
          props: {
            id: "form",
            fields: [{ type: "FormField", props: { id: "size", kind: "select", label: "Size" } }],
          },
        },
      ],
    },
    "select.select",
  ],
];

describe("text in a box over a picture with a Neutral overlay (#2965)", () => {
  it.each(BOXES)("is the page's in a %s's (%o)", (type, props, selector) => {
    const over = textOf(drawn([node(type, { ...props, ...NEUTRAL })]), selector);
    expect(over.length).toBeGreaterThan(0);
    expect(new Set(over.map(String))).toEqual(new Set([String(EVERY_DEVICE)]));

    // Nothing on the page's own background, nor over the picture under the page's colour.
    for (const without of [{}, { ...NEUTRAL, overlayColor: "base" }]) {
      const plain = textOf(drawn([node(type, { ...props, ...without })]), selector);
      expect(plain).toHaveLength(over.length);
      expect(plain.flat()).toEqual([]);
    }
  });

  it("leaves what isn't a box in the section's colour: a plan with only a border, a title", () => {
    const page = drawn([node("Pricing", NEUTRAL)]);
    const plain = textOf(page, ".site-pricing-plan:not([data-featured]), h2, h3, label");
    expect(plain.length).toBeGreaterThan(3);
    expect(plain.flat()).toEqual([]);
    expect(page.querySelector("section")?.classList.contains("text-neutral-content")).toBe(true);
  });

  it("keeps a Text colour chosen for the section in its boxes, on the devices it's set for", () => {
    const faq = (lookColor: unknown) =>
      textOf(drawn([node("Faq", { ...NEUTRAL, lookColor })]), ".site-faq-item")[0];
    expect(faq("primary")).toEqual([]);
    expect(faq(phoneOnly("primary"))).toEqual(TABLET_UP);
    expect(
      faq({ $responsive: { mobile: "default", tablet: "primary", desktop: "default" } }),
    ).toEqual(["max-md:text-base-content", "lg:text-base-content"]);
    // The theme's own, and a colour it doesn't know, which draw nothing, are no choice.
    expect(faq("default")).toEqual(EVERY_DEVICE);
    expect(faq("no such colour")).toEqual(EVERY_DEVICE);
  });

  it("keeps one chosen for the element, or for one round it, and reaches a box inside others", () => {
    const accordion = (own: object, round: object) =>
      textOf(
        drawn([
          node("Section", {
            ...NEUTRAL,
            content: [
              node("Columns", {
                ...round,
                columns: [
                  {
                    type: "Column",
                    props: { id: "one", content: [node("Accordion", { ...own })] },
                  },
                ],
              }),
            ],
          }),
        ]),
        ".site-accordion-item",
      )[0];
    expect(accordion({}, {})).toEqual(EVERY_DEVICE);
    expect(accordion({ lookColor: "primary" }, {})).toEqual([]);
    expect(accordion({}, { lookColor: "primary" })).toEqual([]);
    expect(accordion({ lookColor: phoneOnly("primary") }, {})).toEqual(TABLET_UP);
    expect(accordion({ lookColor: phoneOnly("primary") }, { lookColor: "accent" })).toEqual([]);
  });

  it("counts a kind's look in the theme as chosen (3.12)", () => {
    const page = drawn([node("Section", { ...NEUTRAL, content: [node("Accordion")] })], {
      looks: { Accordion: { lookColor: "primary" } },
    });
    expect(textOf(page, ".site-accordion-item")[0]).toEqual([]);
  });

  it("keeps an element's anchor, class and Text colour on its root", () => {
    const page = drawn([
      node("Section", {
        ...NEUTRAL,
        content: [
          node("Accordion", {
            lookColor: "primary",
            advanced: { anchorId: "questions", className: "own" },
          }),
        ],
      }),
    ]);
    const root = page.querySelector(".site-accordion");
    expect(root?.id).toBe("questions");
    expect(root?.classList.contains("own")).toBe(true);
    expect(root?.classList.contains("text-primary!")).toBe(true);
  });
});

describe("useBox in a section whose own frame sets a text colour (#1637)", () => {
  function BoxView() {
    const box = useBox();
    return <div className={box("t-box bg-base-100")}>Text</div>;
  }
  const library = createLibrary({
    Box: defineComponent({
      label: "Box",
      icon: "star",
      place: "child",
      fields: {},
      defaults: {},
      render: () => <BoxView />,
    }),
    // As the Hero draws its text over its own picture, and as it does over the page's colour.
    ...Object.fromEntries(
      ["bg-neutral text-neutral-content", "bg-primary", "bg-base-100 text-base-content", ""].map(
        (frame, at) => [
          `Framed${at}`,
          defineSection({
            label: "Framed",
            icon: "star",
            name: "framed",
            frame: () => frame,
            background: false,
            fields: { items: { kind: "slot", label: "Items", allow: ["Box"] } },
            defaults: { contentWidth: "wide", items: [] },
            render: ({ slots }) => {
              const Items = slots.items;
              return <Items />;
            },
          }),
        ],
      ),
    ),
  });
  const box = (type: string) =>
    /class="(t-box[^"]*)"/.exec(
      renderNodesToHtml(
        [{ type, props: { id: "s", items: [{ type: "Box", props: { id: "b" } }] } }],
        library,
        EDITOR_RENDER_CONTEXT,
      ),
    )?.[1];

  it("gives its box the page's text colour, and none where the frame's text is the page's", () => {
    expect(box("Framed0")).toBe("t-box bg-base-100 text-base-content");
    expect(box("Framed1")).toBe("t-box bg-base-100 text-base-content");
    expect(box("Framed2")).toBe("t-box bg-base-100");
    expect(box("Framed3")).toBe("t-box bg-base-100");
  });
});

describe("a small line in a box (#2965, #1640)", () => {
  const library = createLibrary({ ...siteLibrary.components, ...turningCardsComponents });
  /** The card in a section of `variant` with `values`, and its small line's classes. */
  const cardIn = (variant: "cards" | "list", values: Readonly<Record<string, unknown>>) => {
    const { TurningCards, TurningCard } = turningCardsComponents;
    const card = { type: "TurningCard", props: { ...TurningCard.defaults, id: "card" } };
    const page = pageOf(
      renderNodesToHtml(
        [
          {
            type: "TurningCards",
            props: { ...TurningCards.defaults, ...values, variant, items: [card], id: "cards" },
          },
        ],
        library,
        EDITOR_RENDER_CONTEXT,
      ),
    );
    return {
      text: textOf(page, ".site-turning-card")[0],
      line: page.querySelector(".site-turning-card p.text-small")?.className,
    };
  };

  it("is drawn for the card it's on, not the picture: the page's text colour, faded", () => {
    expect(cardIn("list", NEUTRAL)).toEqual({ text: EVERY_DEVICE, line: "text-small opacity-80" });
    expect(cardIn("list", {})).toEqual({ text: [], line: "text-small opacity-80" });
  });

  it("isn't faded on a card in its turn's colour, whose own text colour stays", () => {
    expect(cardIn("cards", NEUTRAL)).toEqual({ text: [], line: "text-small" });
  });
});
