import { optionsOf, t } from "@webforge/i18n/components";
import { type ImageValue, WALL_CLASS } from "@webforge/model";
import type { ReactNode } from "react";
import { CARD_ROWS } from "../card-rows.js";
import {
  CARD_COLORS_FIELD,
  CardTurns,
  TurnedCardGround,
  takesTurns,
  turnsRow,
  useCard,
} from "../card-turns.js";
import { CAROUSEL_DOTS_FIELD, CAROUSEL_SLIDE_CLASSES, carouselFrame } from "../carousel-frame.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import {
  contentWidthClass,
  defineSection,
  OPTIONAL_TEXT_FIELDS,
  smallLineField,
  TITLE_FIELD,
} from "../frame.js";
import { CARD_HOVER_FIELDS, hoverClasses } from "../motion.js";
import { PlacedPicture, pictureField } from "../picture.js";
import { plainText } from "../plain-text.js";
import { LARGE_QUOTE_CLASSES, QuotedBy, QuoteMark } from "../quote.js";
import { ratingOf } from "../ratings.js";
import type { RenderContext } from "../schema.js";
import { createItemsContext, starterItems } from "../section-items.js";
import { OVERALL_RATING_FIELD, OverallRating, RATING_FIELD, Stars } from "../stars.js";
import { BODY_TEXT_CLASSES, SectionHeader } from "../typography.js";

const TESTIMONIALS_LAYOUTS = ["cards", "large", "photos", "single", "wall"] as const;
type TestimonialsLayout = (typeof TESTIMONIALS_LAYOUTS)[number];

/**
 * The grid each layout lays its testimonials out in, the slot's own element; none one at a time,
 * whose strip lays them out. A wall is centred rows of cards at their own heights, two across from
 * `sm` and three from `lg`, until there are enough for the theme's stylesheet to give it columns
 * (`wallRules`). It keeps `flex-wrap` then, which the canvas reads to take drops on either side.
 */
const GRID_CLASS = {
  cards: CARD_ROWS.threeGap6,
  large: "mx-auto grid max-w-3xl gap-16",
  photos: CARD_ROWS.twoGap10,
  single: undefined,
  wall: `${CARD_ROWS.twoThreeLgGap6} items-start ${WALL_CLASS}`,
} as const satisfies Record<TestimonialsLayout, string | undefined>;

/**
 * What a layout has no use for: dots without a strip, a hover the strip would cut, and a card's
 * colours without cards.
 */
const HIDDEN_IN = {
  cards: ["dots"],
  large: ["dots", "cardColors"],
  photos: ["dots", "cardColors"],
  single: ["hover", "hoverSpeed", "hoverEasing", "cardColors"],
  wall: ["dots"],
} as const satisfies Record<
  TestimonialsLayout,
  readonly ("dots" | "cardColors" | keyof typeof CARD_HOVER_FIELDS)[]
>;

/** The layout of the Testimonials section a testimonial is in, and its cards' hover effect's classes. */
const [TestimonialsItems, useTestimonialsItems] = createItemsContext<TestimonialsLayout>("cards");

/**
 * What customers say (F-ED-6's testimonials): a title and testimonials, each a quote, a name, what
 * they are ("Owner, Hightown Plumbing") and a photo, edited on the canvas and as a list in the Edit
 * panel. Laid out as cards, as large quotes one under another, with each photo beside its quote, one
 * at a time in a strip that swipes (#1597), or as a wall of cards at their own heights (#1601). Each
 * can have a rating (#1532), and the section one overall (#1599). Each is a `<figure>`: the quote a `<blockquote>`, the name its caption.
 */
const testimonials = defineSection({
  label: t("section.testimonials"),
  icon: "message-square-quote",
  name: "testimonials",
  category: t("category.testimonials"),
  variants: optionsOf("field.testimonialsLayout.", TESTIMONIALS_LAYOUTS).map((layout) => ({
    ...layout,
    hides: HIDDEN_IN[layout.value],
  })),
  fields: {
    title: TITLE_FIELD,
    // Off on a site saved before it had one, and on a new section (#1598).
    ...OPTIONAL_TEXT_FIELDS,
    overallRating: OVERALL_RATING_FIELD,
    ratingLine: smallLineField(t("field.ratingLine"), t("field.ratingLine.help")),
    items: { kind: "slot", label: t("field.testimonials"), allow: ["Testimonial"] },
    dots: { ...CAROUSEL_DOTS_FIELD, help: t("field.testimonialsDots.help") },
    cardColors: CARD_COLORS_FIELD,
    // Every card alike under the pointer, those added later too (F-DS-5, 2.12).
    ...CARD_HOVER_FIELDS,
  },
  defaults: {
    contentWidth: "wide",
    title: t("starter.testimonialsTitle"),
    showText: false,
    text: `<p>${t("starter.testimonialsText")}</p>`,
    overallRating: "none",
    ratingLine: "",
    dots: "above",
    items: starterItems(
      "Testimonial",
      "testimonial",
      Array.from({ length: 3 }, () => ({
        quote: t("starter.testimonialQuote"),
        name: t("starter.testimonialName"),
        role: t("starter.testimonialRole"),
      })),
    ),
  },
  ratings: ["overallRating", "ratingLine"],
  behaviours: ({ variant }) => (variant === "single" ? ["carousel"] : []),
  render: ({ values, slots, context }) => {
    const Items = slots.items;
    const layout = values.variant;
    const turned = (layout === "cards" || layout === "wall") && takesTurns(values.cardColors);
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <SectionHeader
          title={values.title}
          text={values.text}
          showText={values.showText}
          align={values.showText ? "narrow" : "centre"}
        />
        {/* Closer to the title than the testimonials are. */}
        <OverallRating
          value={values.overallRating}
          line={values.ratingLine}
          context={context}
          className="-mt-4"
        />
        <TestimonialsItems
          layout={layout}
          hover={layout === "single" ? "" : hoverClasses(values, "card")}
        >
          <CardTurns turned={turned}>
            {layout === "single" ? (
              carouselFrame({
                // The canvas has an editor for a title, not its text.
                label: plainText(values.title) ?? context.siteText("siteText.testimonials"),
                siteText: context.siteText,
                className: "mx-auto max-w-3xl",
                dots: values.dots,
                children: <Items />,
              })
            ) : (
              <Items className={turnsRow(GRID_CLASS[layout], turned)} />
            )}
          </CardTurns>
        </TestimonialsItems>
      </div>
    );
  },
});

/** A testimonial's photo, round (`className` sizes it); nothing without one. */
function Photo({
  photo,
  context,
  className,
}: {
  readonly photo: ImageValue | undefined;
  readonly context: RenderContext;
  readonly className: string;
}) {
  return (
    <PlacedPicture
      placed={photo}
      context={context}
      sizes="96px"
      // On the `<picture>`, the row's own item: a long text beside it would squash it (#3034).
      pictureClassName="shrink-0"
      className={`${className} rounded-full object-cover`}
    />
  );
}

/**
 * The quote mark a card starts with, and its rating at the far end of the same line. Both are in the
 * card: a surface of the page whatever its section has behind it (`inBox`), or its turn's colour.
 */
function CardMarks({
  rating,
  inBox,
  context,
}: {
  readonly inBox: boolean;
  readonly rating: unknown;
  readonly context: RenderContext;
}) {
  const mark = <QuoteMark inBox={inBox} />;
  // On a line of its own without a rating, so a card has the element it had before there were any.
  return ratingOf(rating) !== undefined ? (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      {mark}
      <Stars value={rating} context={context} inBox={inBox} />
    </div>
  ) : (
    mark
  );
}

/** A testimonial as its section's layout draws it. */
function TestimonialView({
  quote,
  name,
  role,
  photo,
  rating,
  context,
}: {
  readonly quote: ReactNode;
  readonly name: ReactNode;
  readonly role: ReactNode;
  readonly photo: ImageValue | undefined;
  readonly rating: unknown;
  readonly context: RenderContext;
}) {
  const { layout, hover } = useTestimonialsItems();
  const { box, colours, inBox } = useCard();
  const caption = (
    <figcaption>
      <QuotedBy name={name} line={role} />
    </figcaption>
  );
  if (layout === "photos") {
    return (
      <figure className={`site-testimonial flex items-start gap-6${hover}`}>
        <Photo photo={photo} context={context} className="size-24" />
        {/* A long word breaks: the photo gives no room for it. */}
        <div className="space-y-4 wrap-anywhere">
          <Stars value={rating} context={context} />
          <blockquote className={BODY_TEXT_CLASSES}>
            <p>{quote}</p>
          </blockquote>
          {caption}
        </div>
      </figure>
    );
  }
  if (layout === "large" || layout === "single") {
    const figure = (
      <figure
        className={`site-testimonial flex${layout === "single" ? " w-full" : ""} flex-col items-center gap-6 text-center${hover}`}
      >
        <Stars value={rating} context={context} />
        {/* A pull quote, larger than running text. */}
        <blockquote className={LARGE_QUOTE_CLASSES}>
          <p>{quote}</p>
        </blockquote>
        <div className="flex items-center gap-4 text-left">
          <Photo photo={photo} context={context} className="size-14" />
          {caption}
        </div>
      </figure>
    );
    return layout === "single" ? <div className={CAROUSEL_SLIDE_CLASSES}>{figure}</div> : figure;
  }
  return (
    <figure
      className={box(
        `site-testimonial wf-card flex flex-col gap-4 rounded-box ${colours.card} p-6${hover}`,
      )}
    >
      <CardMarks rating={rating} inBox={inBox} context={context} />
      <blockquote className={`flex-1 ${BODY_TEXT_CLASSES}`}>
        <p>{quote}</p>
      </blockquote>
      <div className="flex items-center gap-4">
        <Photo photo={photo} context={context} className="size-12" />
        {caption}
      </div>
    </figure>
  );
}

/** One testimonial: a quote, who said it, and their photo. */
const testimonial = defineComponent({
  label: t("element.testimonial"),
  icon: "message-square-text",
  place: "child",
  // Its card, in its turn's colour (#1571) or as `useBox` fills it: what its text is measured on (#3026).
  ownSurface: [
    { draws: "turns", whenParent: { variant: "cards", cardColors: "turns" } },
    { draws: "turns", whenParent: { variant: "wall", cardColors: "turns" } },
    { draws: { box: "card" }, whenParent: { variant: "cards" } },
    { draws: { box: "card" }, whenParent: { variant: "wall" } },
  ],
  fields: {
    quote: { kind: "text", label: t("field.quote"), inline: true },
    name: { kind: "text", label: t("field.testimonialName"), inline: true },
    role: { kind: "text", label: t("field.testimonialRole"), inline: true },
    photo: pictureField(t("field.photo")),
    rating: RATING_FIELD,
  },
  defaults: {
    quote: t("starter.testimonialQuote"),
    name: t("starter.testimonialName"),
    role: t("starter.testimonialRole"),
    rating: "none",
  },
  ratings: ["rating"],
  // Its samples read as a real customer's, so they're examples too (#1228).
  saidBy: { fields: ["quote", "name", "role"], samplesAreExamples: true },
  render: ({ values, context }) => (
    <TurnedCardGround>
      <TestimonialView
        quote={values.quote}
        name={values.name}
        role={values.role}
        photo={values.photo}
        rating={values.rating}
        context={context}
      />
    </TurnedCardGround>
  ),
});

/** The Testimonials section and its testimonials. */
export const testimonialsComponents: Readonly<Record<string, ComponentDef>> = {
  Testimonials: testimonials,
  Testimonial: testimonial,
};
