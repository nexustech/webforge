import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import page from "../../../docs/components.md?raw";
import { defineComponent } from "./define.js";
import { contentWidthClass, defineSection, TEXT_FIELD, TITLE_FIELD } from "./frame.js";
import { EDITOR_RENDER_CONTEXT } from "./library.js";
import { CARD_HOVER_FIELDS, hoverClasses } from "./motion.js";
import { renderNodesToHtml } from "./render-static.js";
import source from "./section-items.example.test.tsx?raw";
import { createItemsContext, starterItems } from "./section-items.js";
import { BodyText, SectionHeader, SectionTitle } from "./typography.js";

// docs/components.md's worked example of a section with items (#1997), compiled and drawn here so
// it can't drift: the lines between the markers are the ones the page shows, word for word.

// docs:start
// Labels are plain here to keep it short; a family's go through t(), as above.
type CardsLayout = "grid" | "list";

// What the section tells each card: its layout, and its cards' hover effect.
const [CardsItems, useCardsItems] = createItemsContext<CardsLayout>("grid");

/** A card, as its section's layout draws it. */
function CardView({ title, text }: { readonly title: ReactNode; readonly text: ReactNode }) {
  const { layout, hover } = useCardsItems();
  return (
    <div
      className={`site-card rounded-box bg-base-200 p-6${layout === "list" ? " md:flex" : ""}${hover}`}
    >
      <SectionTitle size="small">{title}</SectionTitle>
      <BodyText className="mt-2">{text}</BodyText>
    </div>
  );
}

const card = defineComponent({
  label: "Card",
  place: "child",
  fields: { title: TITLE_FIELD, text: TEXT_FIELD },
  defaults: { title: "A card", text: "<p>A few words.</p>" },
  render: ({ values }) => <CardView title={values.title} text={values.text} />,
});

const cards = defineSection({
  label: "Cards",
  name: "cards",
  variants: [
    { label: "Grid", value: "grid" },
    { label: "List", value: "list" },
  ],
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    items: { kind: "slot", label: "Cards", allow: ["Card"] },
    // Every card alike under the pointer.
    ...CARD_HOVER_FIELDS,
  },
  defaults: {
    contentWidth: "wide",
    title: "Our cakes",
    text: "<p>Baked each morning.</p>",
    // Placed with two cards, ids card-0 and card-1.
    items: starterItems("Card", "card", [
      { title: "Sponge", text: "<p>Light, with jam.</p>" },
      { title: "Fruit", text: "<p>Rich, with brandy.</p>" },
    ]),
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <SectionHeader title={values.title} text={values.text} align="narrow" />
        <CardsItems layout={values.variant} hover={hoverClasses(values)}>
          <Items
            className={values.variant === "list" ? "grid gap-4" : "grid gap-6 md:grid-cols-3"}
          />
        </CardsItems>
      </div>
    );
  },
});
// docs:end

const library = { components: { Cards: cards, Card: card } };
const drawn = (props: Readonly<Record<string, unknown>> = {}) =>
  renderNodesToHtml(
    [{ type: "Cards", props: { ...cards.defaults, ...props, id: "cards" } }],
    library,
    EDITOR_RENDER_CONTEXT,
  );

describe("docs/components.md's section with items (#1997)", () => {
  it("is on the page word for word", () => {
    const own = source.replaceAll("\r\n", "\n");
    const example = own.slice(
      own.indexOf("// docs:start\n") + "// docs:start\n".length,
      own.indexOf("// docs:end"),
    );
    expect(page.replaceAll("\r\n", "\n")).toContain(`\`\`\`tsx\n${example}\`\`\``);
  });

  it("is placed with its starter cards, under its header, laid out as its layout says", () => {
    const html = drawn();
    expect(html).toContain('<div class="mx-auto max-w-3xl text-center">');
    expect(html.match(/class="site-card rounded-box bg-base-200 p-6"/g)).toHaveLength(2);
    expect(cards.defaults.items).toEqual([
      { type: "Card", props: { id: "card-0", title: "Sponge", text: "<p>Light, with jam.</p>" } },
      { type: "Card", props: { id: "card-1", title: "Fruit", text: "<p>Rich, with brandy.</p>" } },
    ]);
    expect(
      drawn({ variant: "list" }).match(/site-card rounded-box bg-base-200 p-6 md:flex/g),
    ).toHaveLength(2);
  });

  it("tells its cards their hover effect", () => {
    expect(drawn({ hover: "lift" })).toContain("motion-safe:hover:-translate-y-1");
  });
});
