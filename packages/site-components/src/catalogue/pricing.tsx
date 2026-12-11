import { componentReason, t } from "@webforge/i18n/components";
import { createContext, type ReactNode, useContext } from "react";
import { CARD_ROWS } from "../card-rows.js";
import { defineComponent } from "../define.js";
import { contentWidthClass, defineSection } from "../frame.js";
import type { ComponentDef } from "../library.js";
import { CARD_HOVER_FIELDS, hoverClasses } from "../motion.js";
import { optionsOf } from "../options.js";
import type { RenderContext } from "../schema.js";
import { BodyText, ButtonLink, SectionIntro, SectionTitle } from "../typography.js";

const PRICING_LAYOUTS = ["cards", "list"] as const;
type PricingLayout = (typeof PRICING_LAYOUTS)[number];

/** The grid each layout lays its plans out in, the slot's own element. */
const GRID_CLASS = {
  cards: CARD_ROWS.threeGap6,
  list: "mx-auto grid max-w-3xl gap-4",
} as const satisfies Record<PricingLayout, string>;

/** The layout of the Pricing section a plan is in, and its cards' hover effect's classes. */
const PricingContext = createContext<{ readonly layout: PricingLayout; readonly hover: string }>({
  layout: "cards",
  hover: "",
});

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
  // A price list: a restaurant's menu, which its structured data links to (#1995).
  listsPrices: true,
  name: "pricing",
  category: t("category.pricing"),
  variants: optionsOf("field.pricingLayout.", PRICING_LAYOUTS),
  fields: {
    title: { kind: "text", label: t("field.title"), inline: true },
    text: { kind: "richtext", label: t("field.text"), inline: true },
    items: { kind: "slot", label: t("field.plans"), allow: ["PricingPlan"] },
    // Every card alike under the pointer, those added later too (F-DS-5, 2.12).
    ...CARD_HOVER_FIELDS,
  },
  defaults: {
    contentWidth: "wide",
    title: t("starter.pricingTitle"),
    text: `<p>${t("starter.pricingText")}</p>`,
    items: STARTER_PLANS.map((plan, index) => ({
      type: "PricingPlan",
      props: {
        // Placing the section gives every plan an id of its own.
        id: `pricing-plan-${index}`,
        name: t(plan.name),
        price: t(plan.price),
        period: t("starter.planPeriod"),
        details: `<p>${t("starter.planDetails")}</p>`,
        buttonLabel: t("starter.planButton"),
        featured: plan.featured,
        badge: t("starter.planBadge"),
      },
    })),
  },
  frame: () => "bg-base-100",
  render: ({ values, slots }) => {
    const Items = slots.items;
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <div className="mx-auto max-w-3xl text-center">
          <SectionTitle>{values.title}</SectionTitle>
          <SectionIntro className="mt-4">{values.text}</SectionIntro>
        </div>
        <PricingContext value={{ layout: values.variant, hover: hoverClasses(values) }}>
          <Items className={GRID_CLASS[values.variant]} />
        </PricingContext>
      </div>
    );
  },
});

/** A plan as its section's layout draws it. */
function PricingPlanView({
  name,
  price,
  period,
  details,
  buttonLabel,
  link,
  featured,
  badge,
  context,
}: {
  readonly name: ReactNode;
  readonly price: ReactNode;
  readonly period: ReactNode;
  readonly details: ReactNode;
  readonly buttonLabel: string;
  readonly link: unknown;
  readonly featured: boolean;
  /** Said of a highlighted plan in its heading ("Recommended"); nothing when empty. */
  readonly badge: string;
  readonly context: RenderContext;
}) {
  const { layout, hover } = useContext(PricingContext);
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
      <span className="text-sm opacity-80">{period}</span>
    </p>
  );
  if (layout === "list") {
    return (
      <div
        className={`site-pricing-plan flex flex-col gap-4 rounded-box p-5 sm:flex-row sm:items-start sm:justify-between ${
          featured ? "border-l-4 border-primary bg-base-200" : "border border-base-300"
        }${hover}`}
        data-featured={featured ? "" : undefined}
      >
        <div>
          {title}
          <BodyText className="mt-2">{details}</BodyText>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-3 sm:items-end">
          {amount("text-2xl")}
          <ButtonLink
            label={buttonLabel}
            link={link}
            context={context}
            kind={featured ? "primarySmall" : "outlineSmall"}
          />
        </div>
      </div>
    );
  }
  return (
    <div
      className={`site-pricing-plan flex flex-col gap-4 rounded-box p-6 ${
        // A ring, which takes no room: the plans line up with or without it.
        featured
          ? "border border-primary bg-base-200 ring-1 ring-primary"
          : "border border-base-300"
      }${hover}`}
      data-featured={featured ? "" : undefined}
    >
      {title}
      {amount("font-heading text-4xl")}
      <BodyText className="flex-1">{details}</BodyText>
      <ButtonLink
        label={buttonLabel}
        link={link}
        context={context}
        kind={featured ? "primary" : "outline"}
      />
    </div>
  );
}

/** One plan of a Pricing section: a name, a price, what's included and a button. */
const pricingPlan = defineComponent({
  label: t("element.pricingPlan"),
  place: "child",
  fields: {
    name: { kind: "text", label: t("field.planName"), inline: true },
    price: { kind: "text", label: t("field.planPrice"), inline: true },
    period: { kind: "text", label: t("field.pricePeriod"), inline: true },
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
    details: `<p>${t("starter.planDetails")}</p>`,
    buttonLabel: t("starter.planButton"),
    featured: false,
    badge: t("starter.planBadge"),
  },
  render: ({ values, context }) => (
    <PricingPlanView
      name={values.name}
      price={values.price}
      period={values.period}
      details={values.details}
      buttonLabel={values.buttonLabel.trim()}
      link={values.link}
      featured={values.featured}
      badge={values.badge.trim()}
      context={context}
    />
  ),
});

/** The Pricing section and its plans. */
export const pricingComponents: Readonly<Record<string, ComponentDef>> = {
  Pricing: pricing,
  PricingPlan: pricingPlan,
};
