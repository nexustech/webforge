import type { ReactNode } from "react";
import { defineComponent } from "./define.js";
import { contentWidthClass, defineSection, TEXT_FIELD, TITLE_FIELD } from "./frame.js";
import { CARD_HOVER_FIELDS, hoverClasses } from "./motion.js";
import { createItemsContext, starterItems } from "./section-items.js";
import { BodyText, SectionHeader, SectionTitle } from "./typography.js";

// docs/components.md's worked example of a section with items (#1997). Its test,
// section-items.example.test.tsx, draws it and checks the page shows the lines between the
// markers word for word, so the page can't drift from code that compiles and draws.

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

/** The example's family, as a catalogue family is listed. */
export const cardsComponents = { Cards: cards, Card: card };
