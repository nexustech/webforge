import { optionsOf, t } from "@webforge/i18n/components";
import { CARD_TURNS_CLASS } from "@webforge/model";
import { useContext } from "react";
import { useBox } from "./box-text.js";
import { cardColours, flippedCard } from "./card-colours.js";
import { CARD_ROWS } from "./card-rows.js";
import { defineComponent } from "./define.js";
import {
  contentWidthClass,
  defineSection,
  smallLineField,
  TEXT_FIELD,
  TITLE_FIELD,
} from "./frame.js";
import { LucideIcon } from "./icons.js";
import { OwnGround } from "./on-ground.js";
import { createFactsContext, createItemsContext } from "./section-items.js";
import {
  BodyText,
  ButtonLink,
  SectionHeader,
  SectionTitle,
  SmallLine,
  TextGroundContext,
  useMark,
} from "./typography.js";

// A section whose cards take the theme's colours in turn (#1641), for the tests and stories of
// `cardColours` and `ownSurface`. Webforge's own sections have them through `card-turns.tsx`; this
// one has on a card what no single one of theirs does: a mark, a small line,
// running text with a link and an outlined button on each card, and a card that stands out in the
// other palette's colours and takes no turn. Two settings of the section's that aren't its layout
// do the same to every card, as a section's own may. Its words are other sections', as it's in no library.

const LAYOUTS = ["cards", "list"] as const;
const [CardsItems, useCardsItems] = createItemsContext<(typeof LAYOUTS)[number] | "reversed">(
  "cards",
);
/** The section's Colours, which say what a card in the other palette flips to. */
const [SectionFacts, useSectionFacts] = createFactsContext<{ readonly colors: string }>({
  colors: "page",
});

/** A card's icon, which has to be drawn inside what says what the card is on. */
function CardMark({ inBox }: { readonly inBox: boolean }) {
  return <LucideIcon name="wheat" className={`size-8 shrink-0 ${useMark(inBox).icon}`} />;
}

const turningCard = defineComponent({
  label: t("element.feature"),
  icon: "star",
  place: "child",
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    smallNote: smallLineField(t("field.text")),
    featured: { kind: "toggle", label: t("field.title") },
  },
  defaults: {
    title: "Fresh bread",
    text: '<p>Baked each morning. <a href="https://example.com/">See the menu</a>.</p>',
    smallNote: "From £2.50",
    featured: false,
  },
  ownSurface: [
    { draws: "flipped", when: { featured: true } },
    { draws: "flipped", whenParent: { reversed: true } },
    { draws: "turns", whenParent: { variant: "cards" } },
    { draws: "turns", whenParent: { turned: true } },
  ],
  render: ({ values, context }) => {
    const { layout } = useCardsItems();
    const { colors } = useSectionFacts();
    const reversed = values.featured || layout === "reversed";
    const box = useBox();
    // A plain card is a box: filled with a surface of the page.
    const inBox = layout !== "cards" && !reversed;
    const around = useContext(TextGroundContext);
    const turned = layout === "cards" && !reversed;
    const colours = cardColours(turned, reversed ? "surface" : around);
    const flipped = reversed ? flippedCard(colors) : undefined;
    // A card in its turn, or in the other palette, has a text colour of its own.
    const card = flipped?.card ?? (turned ? colours.card : box(colours.card));
    return (
      <div
        className={`site-turning-card wf-card flex flex-col items-start gap-4 rounded-box p-6 ${card}`}
        {...flipped?.attributes}
      >
        <TextGroundContext value={colours.ground}>
          <OwnGround ground={turned ? "turned" : reversed ? "page" : undefined}>
            <CardMark inBox={inBox} />
            <SectionTitle size="small">{values.title}</SectionTitle>
            <SmallLine text={values.smallNote} />
            <p className={colours.muted}>4.9 out of 5</p>
            <BodyText>{values.text}</BodyText>
            <ButtonLink
              label="Order now"
              link={{ kind: "url", href: "https://example.com/" }}
              context={context}
              kind="outline"
              place={inBox ? "box" : "around"}
            />
          </OwnGround>
        </TextGroundContext>
      </div>
    );
  },
});

const turningCards = defineSection({
  label: t("section.features"),
  icon: "star",
  name: "turning-cards",
  variants: optionsOf("field.featuresLayout.", LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    items: { kind: "slot", label: t("field.features"), allow: ["TurningCard"] },
    turned: { kind: "toggle", label: t("field.title") },
    reversed: { kind: "toggle", label: t("field.title") },
  },
  defaults: {
    contentWidth: "wide",
    title: "What we bake",
    text: "<p>Something for every morning.</p>",
    items: [],
    turned: false,
    reversed: false,
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    const layout = values.reversed ? "reversed" : values.turned ? "cards" : values.variant;
    const turns = layout === "cards" ? ` ${CARD_TURNS_CLASS}` : "";
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <SectionHeader title={values.title} text={values.text} align="narrow" />
        <CardsItems layout={layout} hover="">
          <SectionFacts facts={{ colors: values.colors }}>
            <Items className={`${CARD_ROWS.threeGap6}${turns}`} />
          </SectionFacts>
        </CardsItems>
      </div>
    );
  },
});

/** The example's family, as a catalogue family is listed. */
export const turningCardsComponents = { TurningCards: turningCards, TurningCard: turningCard };
