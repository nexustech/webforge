import { optionsOf, t } from "@webforge/i18n/components";
import type { ReactNode } from "react";
import { useBox } from "./box-text.js";
import { defineComponent } from "./define.js";
import { contentWidthClass, defineSection, TEXT_FIELD, TITLE_FIELD } from "./frame.js";
import { CARD_HOVER_FIELDS, hoverClasses } from "./motion.js";
import { createItemsContext, starterItems } from "./section-items.js";
import { BodyText, SectionHeader, SectionTitle } from "./typography.js";

// docs/components.md's worked example of a section with items (#1997). Its test,
// section-items.example.test.tsx, draws it and checks the page shows the lines between the
// markers word for word, so the page can't drift from code that compiles and draws.

// docs:start
// Its words are the Features family's, to keep it short; a family of its own adds its strings
// to a file of its own, as above.
const CARDS_LAYOUTS = ["cards", "list"] as const;
type CardsLayout = (typeof CARDS_LAYOUTS)[number];

// What the section tells each card: its layout, and its cards' hover effect.
const [CardsItems, useCardsItems] = createItemsContext<CardsLayout>("cards");

/** A card, as its section's layout draws it. */
function CardView({ title, text }: { readonly title: ReactNode; readonly text: ReactNode }) {
  const { layout, hover } = useCardsItems();
  // Its text is in the page's colour, over a section's picture too (#2965).
  const box = useBox();
  return (
    <div
      className={box(
        `site-card rounded-box bg-base-200 p-6${layout === "list" ? " md:flex" : ""}${hover}`,
      )}
    >
      <SectionTitle size="small">{title}</SectionTitle>
      <BodyText className="mt-2">{text}</BodyText>
    </div>
  );
}

const card = defineComponent({
  label: t("element.feature"),
  icon: "star",
  place: "child",
  fields: { title: TITLE_FIELD, text: TEXT_FIELD },
  defaults: { title: t("starter.featureTitle"), text: `<p>${t("starter.featureText")}</p>` },
  render: ({ values }) => <CardView title={values.title} text={values.text} />,
});

const cards = defineSection({
  label: t("section.features"),
  icon: "star",
  name: "cards",
  variants: optionsOf("field.featuresLayout.", CARDS_LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    items: { kind: "slot", label: t("field.features"), allow: ["Card"] },
    // Every card alike under the pointer.
    ...CARD_HOVER_FIELDS,
  },
  defaults: {
    contentWidth: "wide",
    title: t("starter.featuresTitle"),
    text: `<p>${t("starter.featuresText")}</p>`,
    // Placed with two cards alike, ids card-0 and card-1.
    items: starterItems(
      "Card",
      "card",
      Array.from({ length: 2 }, () => ({
        title: t("starter.featureTitle"),
        text: `<p>${t("starter.featureText")}</p>`,
      })),
    ),
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <SectionHeader title={values.title} text={values.text} align="narrow" />
        <CardsItems layout={values.variant} hover={hoverClasses(values, "card")}>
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
