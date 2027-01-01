import { componentReason, optionsOf, t } from "@webforge/i18n/components";
import { type ImageValue, nodesIn, ONE_PLAN_CLASS } from "@webforge/model";
import { type ReactNode, useContext } from "react";
import { useBox, useFaded } from "../box-text.js";
import { cardColours, flippedCard } from "../card-colours.js";
import { CARD_ROWS, cardPictureSizes } from "../card-rows.js";
import {
  CARD_COLORS_FIELD,
  CardTurns,
  TurnedCardGround,
  takesTurns,
  turnsRow,
  useTurned,
} from "../card-turns.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import {
  contentWidthClass,
  defineSection,
  SectionWidthContext,
  smallLineField,
  TEXT_FIELD,
  TITLE_FIELD,
} from "../frame.js";
import { isIconName, LucideIcon } from "../icons.js";
import { CARD_HOVER_FIELDS, hoverClasses } from "../motion.js";
import { OwnGround } from "../on-ground.js";
import { Picture, pictureField, pictureRatio, pictureToDraw, placedImage } from "../picture.js";
import type { RenderContext } from "../schema.js";
import { createFactsContext, createItemsContext, starterItems } from "../section-items.js";
import { isShown } from "../shown-header.js";
import {
  BodyText,
  ButtonLink,
  SectionHeader,
  SectionTitle,
  SmallLine,
  TextGroundContext,
  useMark,
} from "../typography.js";
import { IMAGE_SHAPE } from "./image-shapes.js";

const PRICING_LAYOUTS = ["cards", "list"] as const;
type PricingLayout = (typeof PRICING_LAYOUTS)[number];

/** The grid each layout lays its plans out in, the slot's own element. */
const GRID_CLASS = {
  cards: CARD_ROWS.threeGap6,
  list: "mx-auto grid max-w-3xl gap-4",
} as const satisfies Record<PricingLayout, string>;

/** The layout of the Pricing section a plan is in, and its cards' hover effect's classes. */
const [PricingItems, usePricingItems] = createItemsContext<PricingLayout>("cards");

/** How the section draws its highlighted plans (#1592). */
const HIGHLIGHT_STYLES = ["outlined", "reversed"] as const;

/** What marks each line of the lists in the plans' details (#1589). */
const LIST_STYLES = ["bullets", "ticks"] as const;

/** What the section tells each plan besides its layout. */
type PlanFacts = {
  readonly listStyle: (typeof LIST_STYLES)[number];
  /** Whether a single plan is as wide as the section, its details beside the rest of it (#1589). */
  readonly onePlanWide: boolean;
  readonly highlight: (typeof HIGHLIGHT_STYLES)[number];
  /** The section's Colours, which say what a reversed plan reverses to. */
  readonly colors: "page" | "inverse";
};
const [PlanFactsProvider, usePlanFacts] = createFactsContext<PlanFacts>({
  listStyle: "bullets",
  onePlanWide: false,
  highlight: "outlined",
  colors: "page",
});

/** What a new plan includes: a list, so *List style* has something to change. */
const STARTER_DETAILS = `<ul>${[
  t("starter.planLineOne"),
  t("starter.planLineTwo"),
  t("starter.planLineThree"),
]
  .map((line) => `<li><p>${line}</p></li>`)
  .join("")}</ul>`;

/** The starter plans: three steps up, the middle one highlighted. */
const STARTER_PLANS = [
  { name: "starter.planNameBasic", price: "starter.planPriceBasic", featured: false },
  { name: "starter.planNameStandard", price: "starter.planPriceStandard", featured: true },
  { name: "starter.planNamePremium", price: "starter.planPricePremium", featured: false },
] as const;

/**
 * Prices (F-ED-6's prices, the spec's Pricing / Price list): a title, an introduction and plans,
 * each a name, a price, what it's per, what's included and a button, edited on the canvas and as a
 * list in the Edit panel. Laid out as cards side by side, or as a price list, one plan to a row.
 * Each plan's own *Highlight this plan* draws it in the brand colour, in either layout, for as many
 * plans as the person chooses.
 */
const pricing = defineSection({
  label: t("section.pricing"),
  icon: "coins",
  // A price list: a restaurant's menu to its structured data, where it lists no dishes (#1995).
  listsPrices: true,
  name: "pricing",
  category: t("category.pricing"),
  variants: optionsOf("field.pricingLayout.", PRICING_LAYOUTS).map((layout) =>
    layout.value === "cards" ? layout : { ...layout, hides: ["cardColors"] as const },
  ),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    items: { kind: "slot", label: t("field.plans"), allow: ["PricingPlan"] },
    planNote: smallLineField(t("field.pricingNote"), t("field.pricingNote.help")),
    listStyle: {
      kind: "select",
      label: t("field.pricingListStyle"),
      help: t("field.pricingListStyle.help"),
      options: optionsOf("field.pricingListStyle.", LIST_STYLES),
    },
    onePlanWide: {
      kind: "toggle",
      label: t("field.onePlanWide"),
      help: t("field.onePlanWide.help"),
      // A price list's plans are all as wide as each other.
      shownWhen: (values) => values.variant === "cards",
      // One that isn't published doesn't count, as neither the site nor the canvas counts it.
      unavailable: ({ items }) =>
        nodesIn(items).filter(isShown).length > 1
          ? componentReason("field.onePlanWide.unavailable")
          : undefined,
    },
    highlightStyle: {
      kind: "select",
      label: t("field.highlightStyle"),
      help: t("field.highlightStyle.help"),
      options: optionsOf("field.highlightStyle.", HIGHLIGHT_STYLES),
      unavailable: ({ items }) =>
        nodesIn(items).some((plan) => plan.props.featured === true)
          ? undefined
          : componentReason("field.highlightStyle.unavailable"),
    },
    cardColors: { ...CARD_COLORS_FIELD, help: t("field.planColors.help") },
    // Every card alike under the pointer, those added later too (F-DS-5, 2.12).
    ...CARD_HOVER_FIELDS,
  },
  defaults: {
    contentWidth: "wide",
    listStyle: "bullets",
    onePlanWide: false,
    highlightStyle: "outlined",
    title: t("starter.pricingTitle"),
    text: `<p>${t("starter.pricingText")}</p>`,
    items: starterItems(
      "PricingPlan",
      "pricing-plan",
      STARTER_PLANS.map((plan) => ({
        name: t(plan.name),
        price: t(plan.price),
        period: t("starter.planPeriod"),
        details: STARTER_DETAILS,
        buttonLabel: t("starter.planButton"),
        featured: plan.featured,
        badge: t("starter.planBadge"),
      })),
    ),
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    const onePlanWide = values.variant === "cards" && values.onePlanWide === true;
    const turned = values.variant === "cards" && takesTurns(values.cardColors);
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <SectionHeader title={values.title} text={values.text} align="narrow" />
        <PricingItems layout={values.variant} hover={hoverClasses(values, "card")}>
          <PlanFactsProvider
            facts={{
              listStyle: values.listStyle,
              onePlanWide,
              highlight: values.highlightStyle,
              colors: values.colors,
            }}
          >
            <CardTurns turned={turned}>
              <Items
                className={turnsRow(
                  `${GRID_CLASS[values.variant]}${onePlanWide ? ` ${ONE_PLAN_CLASS}` : ""}`,
                  turned,
                )}
              />
            </CardTurns>
          </PlanFactsProvider>
        </PricingItems>
        {/* Closer to its plans than the plans are to the title. */}
        <SmallLine text={values.planNote} className="-mt-4 text-center" />
      </div>
    );
  },
});

/** Whether a plan is drawn in the other palette: a highlighted one, where the section says so. */
const isReversed = (featured: boolean, { highlight }: PlanFacts) =>
  featured && highlight === "reversed";

/**
 * What a plan's small line, marks and button sit on: a reversed plan is a surface of its own, whatever
 * its section has behind it, and one in its turn's colour is on that (#1571), which a highlighted
 * plan never is: it has its own look, and the others take their turns past it. Always drawn, so the canvas's texts aren't mounted again.
 */
function PlanGround({
  featured,
  children,
}: {
  readonly featured: boolean;
  readonly children: ReactNode;
}) {
  const around = useContext(TextGroundContext);
  const reversed = isReversed(featured, usePlanFacts());
  const ground = reversed ? "surface" : around;
  return (
    <TextGroundContext value={ground}>
      <OwnGround ground={reversed ? "page" : undefined}>
        <TurnedCardGround plain={featured}>{children}</TurnedCardGround>
      </OwnGround>
    </TextGroundContext>
  );
}

/**
 * A plan's image, or its icon where it has none (#1593), as its layout draws it: across the top of a
 * card, or small beside the name in a price list. Nothing without either.
 */
function usePlanMark(
  image: ImageValue | undefined,
  icon: string | undefined,
  context: RenderContext,
  mark: ReturnType<typeof useMark>,
) {
  const { layout } = usePricingItems();
  const sectionPx = useContext(SectionWidthContext);
  const picture = pictureToDraw(image, context);
  if (picture !== null) {
    if (layout === "list") {
      return (
        <Picture
          {...picture}
          sizes="64px"
          className="size-16 rounded-box object-cover"
          // The element beside the name, so long text there can't squeeze the image in it.
          pictureClassName="shrink-0"
          shaped
        />
      );
    }
    const shape = IMAGE_SHAPE.landscape;
    // A single plan as wide as its section has it as wide as one of three.
    const sizes = cardPictureSizes({
      across: [
        [768, 3],
        [0, 1],
      ],
      sectionPx,
      shape: shape.ratio,
      ratio: pictureRatio(picture.image),
    });
    return (
      <Picture
        {...picture}
        sizes={sizes}
        className={`${shape.classes} w-full rounded-box object-cover`}
        shaped
      />
    );
  }
  return isIconName(icon) ? (
    <LucideIcon name={icon} className={`size-8 shrink-0 ${mark.icon}`} />
  ) : null;
}

/** A plan as its section's layout draws it. */
function PricingPlanView({
  image,
  icon,
  name,
  price,
  period,
  description,
  details,
  buttonLabel,
  link,
  featured,
  badge,
  context,
}: {
  readonly image: ImageValue | undefined;
  readonly icon: string | undefined;
  readonly name: ReactNode;
  readonly price: ReactNode;
  readonly period: ReactNode;
  /** One small line (#1590): none for a plan stored before there was one. */
  readonly description: string | undefined;
  readonly details: ReactNode;
  readonly buttonLabel: string;
  readonly link: unknown;
  readonly featured: boolean;
  /** Said of a highlighted plan in its heading ("Recommended"); nothing when empty. */
  readonly badge: string;
  readonly context: RenderContext;
}) {
  const { layout, hover } = usePricingItems();
  const facts = usePlanFacts();
  const reversed = isReversed(featured, facts) ? flippedCard(facts.colors) : undefined;
  const root = {
    "data-featured": featured ? "" : undefined,
    ...reversed?.attributes,
  };
  // A highlighted plan is filled with a surface of the page, reversed or not.
  const mark = useMark(featured);
  const place = featured ? "box" : "around";
  const picture = usePlanMark(image, icon, context, mark);
  /** What's included, placed by `place`: its lists marked as the section says. */
  const included = (place: string) => (
    <BodyText
      className={`${place}${facts.listStyle === "ticks" ? ` ${mark.ticks}` : ""}${
        facts.onePlanWide ? " site-pricing-details" : ""
      }`}
    >
      {details}
    </BodyText>
  );
  const box = useBox();
  const faded = useFaded();
  const turned = useTurned() && !featured;
  /** The card's edge and background, `highlighted` those of an outlined highlighted plan. */
  const edge = (highlighted: string) => {
    // Faint, in its own text's colour: on a Background as dark as the plan it still has an edge.
    if (reversed !== undefined) return `border border-current/30 ${reversed.card}`;
    // In its turn's colour (#1571), it keeps the edge's room, so the plans still line up.
    if (turned) return `border border-transparent ${cardColours(true, "other").card}`;
    return featured ? box(highlighted) : "border border-base-300";
  };
  // In the heading, so a screen reader says it with the plan's name: the highlight isn't colour
  // alone (WCAG 1.4.1).
  const title = (
    <SectionTitle size="small">
      {name}
      {featured && badge !== "" && (
        <>
          {" "}
          <span className="badge badge-primary ml-1 align-middle">{badge}</span>
        </>
      )}
    </SectionTitle>
  );
  const amount = (size: string) => (
    <p>
      <span className={`${size} font-bold`}>{price}</span>{" "}
      <span className={faded("text-sm")}>{period}</span>
    </p>
  );
  if (layout === "list") {
    const words = (
      <div>
        {title}
        <SmallLine text={description} className="mt-1" />
        {included("mt-2")}
      </div>
    );
    return (
      <div
        className={`site-pricing-plan flex flex-col gap-4 rounded-box p-5 sm:flex-row sm:items-start sm:justify-between ${edge(
          "border-l-4 border-primary bg-base-200",
        )}${hover}`}
        {...root}
      >
        {picture === null ? (
          words
        ) : (
          <div className="flex items-start gap-4">
            {picture}
            {words}
          </div>
        )}
        <div className="flex shrink-0 flex-col items-start gap-3 sm:items-end">
          {amount("text-2xl")}
          <ButtonLink
            label={buttonLabel}
            link={link}
            context={context}
            kind={featured ? "primarySmall" : "outlineSmall"}
            place={place}
          />
        </div>
      </div>
    );
  }
  return (
    <div
      className={`site-pricing-plan flex flex-col gap-4 rounded-box p-6 ${
        // A ring, which takes no room: the plans line up with or without it.
        edge("border border-primary bg-base-200 ring-1 ring-primary")
      }${hover}`}
      {...root}
    >
      {picture}
      {title}
      {amount("font-heading text-4xl")}
      {/* Under the price, so a plan's own can't move it out of line with the others' (#1590). */}
      <SmallLine text={description} />
      {included("flex-1")}
      <ButtonLink
        label={buttonLabel}
        link={link}
        context={context}
        kind={featured ? "primary" : "outline"}
        place={place}
      />
    </div>
  );
}

/** One plan of a Pricing section: a name, a price, what's included and a button. */
const pricingPlan = defineComponent({
  label: t("element.pricingPlan"),
  icon: "credit-card",
  place: "child",
  // Its section's *Highlighted plan: Reversed* draws a highlighted one in the other palette (#1592).
  ownSurface: [
    { draws: "flipped", when: { featured: true }, whenParent: { highlightStyle: "reversed" } },
    { draws: { box: "base-200" }, when: { featured: true } },
    // The others, in their turns' colours (#1571).
    { draws: "turns", whenParent: { variant: "cards", cardColors: "turns" } },
  ],
  prices: ["price"],
  fields: {
    image: pictureField(t("field.image")),
    icon: {
      kind: "icon",
      label: t("field.icon"),
      // The image is never off in turn: an app that set both would leave neither to change.
      unavailable: ({ image }) =>
        placedImage(image) === undefined
          ? undefined
          : componentReason("field.planIcon.unavailable"),
    },
    name: { kind: "text", label: t("field.planName"), inline: true },
    price: { kind: "text", label: t("field.planPrice"), inline: true },
    period: { kind: "text", label: t("field.pricePeriod"), inline: true },
    description: smallLineField(t("field.planDescription"), t("field.planDescription.help")),
    details: { kind: "richtext", label: t("field.planDetails"), inline: true },
    buttonLabel: { kind: "text", label: t("field.buttonLabel") },
    // Where a visitor goes to buy the plan: an AI app's change to it is always asked about
    // (S18, 5.6).
    link: { kind: "link", label: t("field.buttonLink"), sensitive: true, button: "buttonLabel" },
    featured: {
      kind: "toggle",
      label: t("field.featuredPlan"),
      help: t("field.featuredPlan.help"),
    },
    badge: {
      kind: "text",
      label: t("field.planBadge"),
      help: t("field.planBadge.help"),
      unavailable: (values) =>
        values.featured === true ? undefined : componentReason("field.planBadge.unavailable"),
    },
  },
  defaults: {
    name: t("starter.planNameStandard"),
    price: t("starter.planPriceStandard"),
    period: t("starter.planPeriod"),
    details: STARTER_DETAILS,
    buttonLabel: t("starter.planButton"),
    featured: false,
    badge: t("starter.planBadge"),
  },
  render: ({ values, context }) => (
    <PlanGround featured={values.featured}>
      <PricingPlanView
        image={values.image}
        icon={values.icon}
        name={values.name}
        price={values.price}
        period={values.period}
        description={values.description}
        details={values.details}
        buttonLabel={values.buttonLabel.trim()}
        link={values.link}
        featured={values.featured}
        badge={values.badge.trim()}
        context={context}
      />
    </PlanGround>
  ),
});

/** The Pricing section and its plans. */
export const pricingComponents: Readonly<Record<string, ComponentDef>> = {
  Pricing: pricing,
  PricingPlan: pricingPlan,
};
