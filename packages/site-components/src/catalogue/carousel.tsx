import { optionsOf, t } from "@webforge/i18n/components";
import { type ComponentProps, createContext, useContext } from "react";
import {
  CAROUSEL_CHANGES,
  CAROUSEL_DOTS_FIELD,
  CAROUSEL_SLIDE_CLASSES,
  carouselFrame,
} from "../carousel-frame.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { MARGIN_FIELD, marginClasses, PLAIN_TEXT_FIELD, SectionWidthContext } from "../frame.js";
import {
  Picture,
  type PlacedPictureProps,
  pictureField,
  pictureRatio,
  pictureToDraw,
} from "../picture.js";
import { starterItems } from "../section-items.js";
import { RATING_FIELD, Stars } from "../stars.js";
import { LEAD_TEXT_CLASSES } from "../typography.js";
import { ColumnsLayoutContext, imageSizes, spansWindow } from "./column-layouts.js";
import { IMAGE_SHAPE } from "./image-shapes.js";

const CAROUSEL_LAYOUTS = ["images", "testimonials", "logos"] as const;
/** The layout of the Carousel a slide is in: its picture's size is the layout's. */
const CarouselLayoutContext = createContext<(typeof CAROUSEL_LAYOUTS)[number]>("images");
/** How high a testimonial's photo and a logo show, in px: `size-16` and `max-h-16`. */
const SMALL_PX = 64;
const INTERVALS = ["5", "7", "10"] as const;
/** Autoplay's options, shown together in the Edit panel. */
const AUTOPLAY_GROUP = { id: "autoplay", label: t("field.autoplayGroup") };

/**
 * A logo's share of the strip: half of it on a phone and a quarter from there up, less the strip's
 * `gap-4` between them, so those in view fit it exactly and none is cut (#2981). In the theme's
 * unit, as the gap is: a theme's Spacing changes it, and 1rem would be cut in a Roomy one.
 */
const LOGO_SLIDE_CLASSES =
  "group-data-[layout=logos]/carousel:basis-[calc((100%-var(--spacing)*4)/2)] md:group-data-[layout=logos]/carousel:basis-[calc((100%-var(--spacing)*12)/4)]";

/**
 * Slides of images, testimonials or logos (2.10, G9): one image after another in a strip that
 * swipes and scrolls by itself without JavaScript, its slides snapping into place. `webforge.js`'s
 * "carousel" behaviour adds the previous and next buttons, the arrow keys, the dots and the fade if
 * it has them (#1543) and, if it is set to play automatically, a button to stop it (WCAG 2.2.2); it
 * never plays when the visitor prefers reduced motion, and pauses while the pointer or the focus is
 * on it. On the canvas each slide shows, one under another, to be edited.
 */
const carousel = defineComponent({
  label: t("element.carousel"),
  icon: "gallery-horizontal",
  category: t("category.media"),
  variants: optionsOf("field.carouselLayout.", CAROUSEL_LAYOUTS).map((layout) => ({
    ...layout,
    // Logos always slide: several are in view at once, and fading shows one slide.
    ...(layout.value === "logos" ? { hides: ["change"] as const } : {}),
  })),
  fields: {
    label: { kind: "text", label: t("field.carouselLabel") },
    slides: { kind: "slot", label: t("field.slides"), allow: ["CarouselSlide"] },
    dots: CAROUSEL_DOTS_FIELD,
    change: {
      kind: "select",
      label: t("field.carouselChange"),
      help: t("field.carouselChange.help"),
      options: optionsOf("field.carouselChange.", CAROUSEL_CHANGES),
    },
    autoplay: {
      kind: "toggle",
      label: t("field.autoplay"),
      help: t("field.autoplay.help"),
      optionGroup: AUTOPLAY_GROUP,
    },
    interval: {
      kind: "select",
      label: t("field.interval"),
      optionGroup: AUTOPLAY_GROUP,
      options: optionsOf("field.interval.", INTERVALS),
    },
    margin: MARGIN_FIELD,
  },
  defaults: {
    label: t("starter.carouselLabel"),
    slides: [],
    dots: "none",
    change: "slide",
    autoplay: false,
    interval: "7",
  },
  // Its previews show slides to see its look against (#1450): three, each saying what it's for.
  sample: {
    slides: starterItems(
      "CarouselSlide",
      "sample-slide",
      Array.from({ length: 3 }, () => ({ text: t("starter.slideText"), name: "" })),
      1,
    ),
  },
  behaviours: ["carousel"],
  render: ({ values, slots, context }) => {
    const Slides = slots.slides;
    return carouselFrame({
      // Named even with its name left empty: a nameless region is no landmark (axe).
      label: values.label.trim() === "" ? t("starter.carouselLabel") : values.label,
      siteText: context.siteText,
      className: marginClasses(values.margin).trim(),
      layout: values.variant,
      dots: values.dots,
      change: values.variant === "logos" ? "slide" : values.change,
      autoplayMs: values.autoplay ? Number(values.interval) * 1000 : undefined,
      children: (
        <CarouselLayoutContext value={values.variant}>
          <Slides />
        </CarouselLayoutContext>
      ),
    });
  },
});

/**
 * A slide's picture, asking for a file no wider than its Carousel's layout shows it (X2, #2811): in
 * Images, its Carousel's whole width, which at Full is the window's (#2812).
 */
function SlidePicture({ placed, context, ...props }: Omit<PlacedPictureProps, "sizes">) {
  const layout = useContext(CarouselLayoutContext);
  const columns = useContext(ColumnsLayoutContext);
  const sectionPx = useContext(SectionWidthContext);
  const picture = pictureToDraw(placed, context);
  if (picture === null) return null;
  const ratio = pictureRatio(picture.image);
  if (layout !== "images") {
    const sizes = `${Math.ceil(SMALL_PX * Math.max(1, ratio))}px`;
    return <Picture {...props} {...picture} sizes={sizes} />;
  }
  return (
    <Picture
      {...props}
      {...picture}
      sizes={imageSizes(
        () => undefined,
        columns,
        sectionPx,
        () => IMAGE_SHAPE.wide,
        ratio,
      )}
      spansWindow={spansWindow(undefined, columns, sectionPx)}
      // Cut to the layout's shape: on the canvas too, a crop's own doesn't win over it.
      shaped
    />
  );
}

/** A slide's rating, in a Carousel of testimonials alone (#1532). */
function SlideStars({ value, context }: ComponentProps<typeof Stars>) {
  return useContext(CarouselLayoutContext) === "testimonials" ? (
    <Stars value={value} context={context} />
  ) : null;
}

/**
 * One slide of a Carousel: an image, a text and a name, shown as its Carousel's layout asks. Images
 * show large with the text as a caption; testimonials show the text as a quote, the name, a small
 * photo and a rating; logos show the image alone, several at once.
 */
const carouselSlide = defineComponent({
  label: t("element.carouselSlide"),
  icon: "gallery-horizontal-end",
  place: "child",
  fields: {
    image: pictureField(t("field.image")),
    text: PLAIN_TEXT_FIELD,
    name: { kind: "text", label: t("field.slideName"), inline: true },
    rating: RATING_FIELD,
  },
  defaults: { text: t("starter.slideText"), name: "", rating: "none" },
  hidesWhen: { rating: { unless: { variant: "testimonials" }, of: "parent" } },
  ratings: ["rating"],
  // A customer's words in the Testimonials layout, a picture's caption in the others (#3142).
  saidBy: { fields: ["text", "name"], when: { variant: "testimonials" }, of: "parent" },
  render: ({ values, context }) => {
    // The slide's place in the strip, which the script names "slide, 2 of 5" (role="group"); the
    // figure inside it fills it. A <figure> with a caption may not take that role (#1156).
    return (
      <div className={`site-carousel-slide ${CAROUSEL_SLIDE_CLASSES} ${LOGO_SLIDE_CLASSES}`}>
        <figure className="flex w-full flex-col items-center gap-4 text-center group-data-[layout=logos]/carousel:justify-center">
          <SlidePicture
            placed={values.image}
            context={context}
            // In the slide's centred column, a picture without a width of its own shrinks to its
            // `sizes`. A testimonial's photo and a logo have theirs.
            pictureClassName="group-data-[layout=images]/carousel:w-full"
            className="h-auto w-full rounded-box object-cover group-data-[layout=images]/carousel:aspect-video group-data-[layout=logos]/carousel:max-h-16 group-data-[layout=logos]/carousel:w-auto group-data-[layout=logos]/carousel:rounded-none group-data-[layout=logos]/carousel:object-contain group-data-[layout=testimonials]/carousel:size-16 group-data-[layout=testimonials]/carousel:rounded-full"
          />
          <SlideStars value={values.rating} context={context} />
          <p
            className={`max-w-2xl ${LEAD_TEXT_CLASSES} group-data-[layout=images]/carousel:text-base group-data-[layout=logos]/carousel:hidden group-data-[layout=testimonials]/carousel:text-xl group-data-[layout=testimonials]/carousel:italic`}
          >
            {values.text}
          </p>
          <figcaption className="font-semibold group-data-[layout=images]/carousel:hidden group-data-[layout=logos]/carousel:sr-only">
            {values.name}
          </figcaption>
        </figure>
      </div>
    );
  },
});

/** The Carousel and its slides. */
export const carouselComponents: Readonly<Record<string, ComponentDef>> = {
  Carousel: carousel,
  CarouselSlide: carouselSlide,
};
