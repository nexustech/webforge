import { optionsOf, t } from "@webforge/i18n/components";
import type { ImageValue } from "@webforge/model";
import type { ReactNode } from "react";
import { useBox, useFaded } from "../box-text.js";
import { CARD_ROWS } from "../card-rows.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { contentWidthClass, defineSection, OPTIONAL_TEXT_FIELDS, TITLE_FIELD } from "../frame.js";
import { LucideIcon } from "../icons.js";
import { CARD_HOVER_FIELDS, hoverClasses } from "../motion.js";
import { PlacedPicture, pictureField } from "../picture.js";
import type { RenderContext } from "../schema.js";
import { createItemsContext, starterItems } from "../section-items.js";
import { BODY_TEXT_CLASSES, SectionHeader, useMark } from "../typography.js";

const TESTIMONIALS_LAYOUTS = ["cards", "large", "photos"] as const;
type TestimonialsLayout = (typeof TESTIMONIALS_LAYOUTS)[number];

/** The grid each layout lays its testimonials out in, the slot's own element. */
const GRID_CLASS = {
  cards: CARD_ROWS.threeGap6,
  large: "mx-auto grid max-w-3xl gap-16",
  photos: CARD_ROWS.twoGap10,
} as const satisfies Record<TestimonialsLayout, string>;

/** The layout of the Testimonials section a testimonial is in, and its cards' hover effect's classes. */
const [TestimonialsItems, useTestimonialsItems] = createItemsContext<TestimonialsLayout>("cards");

/**
 * What customers say (F-ED-6's testimonials): a title and testimonials, each a quote, a name, what
 * they are ("Owner, Hightown Plumbing") and a photo, edited on the canvas and as a list in the Edit
 * panel. Laid out as cards, as large quotes one under another, or with each photo beside its quote.
 * Each is a `<figure>`: the quote a `<blockquote>`, the name its caption.
 */
const testimonials = defineSection({
  label: t("section.testimonials"),
  icon: "message-square-quote",
  name: "testimonials",
  category: t("category.testimonials"),
  variants: optionsOf("field.testimonialsLayout.", TESTIMONIALS_LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    // Off on a site saved before it had one, and on a new section (#1598).
    ...OPTIONAL_TEXT_FIELDS,
    items: { kind: "slot", label: t("field.testimonials"), allow: ["Testimonial"] },
    // Every card alike under the pointer, those added later too (F-DS-5, 2.12).
    ...CARD_HOVER_FIELDS,
  },
  defaults: {
    contentWidth: "wide",
    title: t("starter.testimonialsTitle"),
    showText: false,
    text: `<p>${t("starter.testimonialsText")}</p>`,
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
  render: ({ values, slots }) => {
    const Items = slots.items;
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <SectionHeader
          title={values.title}
          text={values.text}
          showText={values.showText}
          align={values.showText ? "narrow" : "centre"}
        />
        <TestimonialsItems layout={values.variant} hover={hoverClasses(values, "card")}>
          <Items className={GRID_CLASS[values.variant]} />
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
      className={`${className} shrink-0 rounded-full object-cover`}
    />
  );
}

/** A testimonial as its section's layout draws it. */
function TestimonialView({
  quote,
  name,
  role,
  photo,
  context,
}: {
  readonly quote: ReactNode;
  readonly name: ReactNode;
  readonly role: ReactNode;
  readonly photo: ImageValue | undefined;
  readonly context: RenderContext;
}) {
  const { layout, hover } = useTestimonialsItems();
  const box = useBox();
  // Its quote mark is in the card.
  const mark = useMark(true);
  const faded = useFaded();
  const caption = (
    <figcaption>
      <span className="block font-semibold">{name}</span>
      <span className={faded("block text-sm")}>{role}</span>
    </figcaption>
  );
  if (layout === "photos") {
    return (
      <figure className={`site-testimonial flex items-start gap-6${hover}`}>
        <Photo photo={photo} context={context} className="size-24" />
        <div className="space-y-4">
          <blockquote className={BODY_TEXT_CLASSES}>
            <p>{quote}</p>
          </blockquote>
          {caption}
        </div>
      </figure>
    );
  }
  if (layout === "large") {
    return (
      <figure className={`site-testimonial flex flex-col items-center gap-6 text-center${hover}`}>
        {/* A pull quote, larger than running text. */}
        <blockquote className="font-heading text-2xl leading-snug italic">
          <p>{quote}</p>
        </blockquote>
        <div className="flex items-center gap-4 text-left">
          <Photo photo={photo} context={context} className="size-14" />
          {caption}
        </div>
      </figure>
    );
  }
  return (
    <figure
      className={box(
        `site-testimonial wf-card flex flex-col gap-4 rounded-box bg-base-200 p-6${hover}`,
      )}
    >
      <LucideIcon name="quote" className={`size-8 ${mark.icon}`} />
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
  // Its card, as `useBox` fills it: what its text is measured on (#3026).
  ownSurface: [{ draws: { box: "card" }, whenParent: { variant: "cards" } }],
  fields: {
    quote: { kind: "text", label: t("field.quote"), inline: true },
    name: { kind: "text", label: t("field.testimonialName"), inline: true },
    role: { kind: "text", label: t("field.testimonialRole"), inline: true },
    photo: pictureField(t("field.photo")),
  },
  defaults: {
    quote: t("starter.testimonialQuote"),
    name: t("starter.testimonialName"),
    role: t("starter.testimonialRole"),
  },
  render: ({ values, context }) => (
    <TestimonialView
      quote={values.quote}
      name={values.name}
      role={values.role}
      photo={values.photo}
      context={context}
    />
  ),
});

/** The Testimonials section and its testimonials. */
export const testimonialsComponents: Readonly<Record<string, ComponentDef>> = {
  Testimonials: testimonials,
  Testimonial: testimonial,
};
