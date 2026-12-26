import { optionsOf, t } from "@webforge/i18n/components";
import { createContext, useContext } from "react";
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
import { StrokeIcon } from "../stroke-icon.js";
import { BUTTON_CLASSES, LEAD_TEXT_CLASSES } from "../typography.js";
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

const PREVIOUS_ICON = "m15 18-6-6 6-6";
const NEXT_ICON = "m9 18 6-6-6-6";
const PAUSE_ICON = "M8 5v14M16 5v14";
const PLAY_ICON = "M7 4v16l13-8z";

/**
 * Slides of images, testimonials or logos (2.10, G9): one image after another in a strip that
 * swipes and scrolls by itself without JavaScript, its slides snapping into place. `webforge.js`'s
 * "carousel" behaviour adds the previous and next buttons, the arrow keys and, if it is set to play
 * automatically, a button to stop it (WCAG 2.2.2); it never plays when the visitor prefers reduced
 * motion, and pauses while the pointer or the focus is on it. On the canvas each slide shows, one
 * under another, to be edited.
 */
const carousel = defineComponent({
  label: t("element.carousel"),
  icon: "gallery-horizontal",
  category: t("category.media"),
  variants: optionsOf("field.carouselLayout.", CAROUSEL_LAYOUTS),
  fields: {
    label: { kind: "text", label: t("field.carouselLabel") },
    slides: { kind: "slot", label: t("field.slides"), allow: ["CarouselSlide"] },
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
  defaults: { label: t("starter.carouselLabel"), slides: [], autoplay: false, interval: "7" },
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
    const button = BUTTON_CLASSES.iconSmall;
    return (
      // A labelled <section> is a region landmark: the carousel's own, named by its label.
      <section
        className={`site-carousel group/carousel space-y-3${marginClasses(values.margin)}`}
        aria-roledescription={context.siteText("siteText.carousel")}
        // Named even with its name left empty: a nameless region is no landmark (axe).
        aria-label={values.label.trim() === "" ? t("starter.carouselLabel") : values.label}
        data-layout={values.variant}
        data-wf-carousel=""
        data-slide-label={context.siteText("siteText.slide")}
        data-slide-of={context.siteText("siteText.slideOf", { n: "{n}", total: "{total}" })}
        data-slides-of={context.siteText("siteText.slidesOf", {
          from: "{from}",
          to: "{to}",
          total: "{total}",
        })}
        {...(values.autoplay ? { "data-interval": `${Number(values.interval) * 1000}` } : {})}
      >
        {/* Shown by the script, which makes them work; the rotation button comes first (APG). */}
        <div className="flex items-center justify-end gap-1" data-wf-carousel-controls="" hidden>
          {values.autoplay ? (
            <button
              type="button"
              className={button}
              data-wf-carousel-play=""
              data-label-stop={context.siteText("siteText.stopSlides")}
              data-label-start={context.siteText("siteText.startSlides")}
              aria-label={context.siteText("siteText.stopSlides")}
            >
              <span className="hidden group-data-[playing]/carousel:inline">
                <StrokeIcon path={PAUSE_ICON} />
              </span>
              <span className="group-data-[playing]/carousel:hidden">
                <StrokeIcon path={PLAY_ICON} />
              </span>
            </button>
          ) : null}
          <button
            type="button"
            className={button}
            data-wf-carousel-previous=""
            aria-label={context.siteText("siteText.previousSlide")}
          >
            <StrokeIcon path={PREVIOUS_ICON} />
          </button>
          <button
            type="button"
            className={button}
            data-wf-carousel-next=""
            aria-label={context.siteText("siteText.nextSlide")}
          >
            <StrokeIcon path={NEXT_ICON} />
          </button>
        </div>
        {/* Focusable, so the keyboard can scroll it without the script too. */}
        {/* biome-ignore lint/a11y/useSemanticElements: a named strip of slides, not a <fieldset> of form controls. */}
        <div
          className="flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth rounded-box motion-reduce:scroll-auto"
          data-wf-carousel-track=""
          role="group"
          aria-label={context.siteText("siteText.slides")}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region the keyboard must reach (axe's scrollable-region-focusable).
          tabIndex={0}
        >
          <CarouselLayoutContext value={values.variant}>
            <Slides />
          </CarouselLayoutContext>
        </div>
        <p className="sr-only" data-wf-carousel-status="" aria-live="polite" />
      </section>
    );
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

/**
 * One slide of a Carousel: an image, a text and a name, shown as its Carousel's layout asks. Images
 * show large with the text as a caption; testimonials show the text as a quote, the name and a
 * small photo; logos show the image alone, several at once.
 */
const carouselSlide = defineComponent({
  label: t("element.carouselSlide"),
  icon: "gallery-horizontal-end",
  place: "child",
  fields: {
    image: pictureField(t("field.image")),
    text: PLAIN_TEXT_FIELD,
    name: { kind: "text", label: t("field.slideName"), inline: true },
  },
  defaults: { text: t("starter.slideText"), name: "" },
  render: ({ values, context }) => {
    // The slide's place in the strip, which the script names "slide, 2 of 5" (role="group"); the
    // figure inside it fills it. A <figure> with a caption may not take that role (#1156).
    return (
      <div className="site-carousel-slide flex shrink-0 basis-full snap-start group-data-[layout=logos]/carousel:basis-1/2 md:group-data-[layout=logos]/carousel:basis-1/4">
        <figure className="flex w-full flex-col items-center gap-4 text-center group-data-[layout=logos]/carousel:justify-center">
          <SlidePicture
            placed={values.image}
            context={context}
            // In the slide's centred column, a picture without a width of its own shrinks to its
            // `sizes`. A testimonial's photo and a logo have theirs.
            pictureClassName="group-data-[layout=images]/carousel:w-full"
            className="h-auto w-full rounded-box object-cover group-data-[layout=images]/carousel:aspect-video group-data-[layout=logos]/carousel:max-h-16 group-data-[layout=logos]/carousel:w-auto group-data-[layout=logos]/carousel:rounded-none group-data-[layout=logos]/carousel:object-contain group-data-[layout=testimonials]/carousel:size-16 group-data-[layout=testimonials]/carousel:rounded-full"
          />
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
