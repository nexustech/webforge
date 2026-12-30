import { optionsOf, t } from "@webforge/i18n/components";
import type { SiteText } from "@webforge/i18n/site-text";
import { RING_CLASS } from "@webforge/model";
import type { ReactNode } from "react";
import { IconButton } from "./icon-button.js";
import { PauseButton } from "./pause-button.js";
import type { FieldDef } from "./schema.js";
import { StrokeIcon } from "./stroke-icon.js";

const PREVIOUS_ICON = "m15 18-6-6 6-6";
const NEXT_ICON = "m9 18 6-6-6-6";

/** Where a carousel's dots can go (#1543): none, in the arrows' row, or in a row under the strip. */
const CAROUSEL_DOTS = ["none", "above", "under"] as const;

/** The *Dots* setting of anything drawn with {@link carouselFrame}: a Carousel's, and Testimonials' (#1597). */
export const CAROUSEL_DOTS_FIELD = {
  kind: "select",
  label: t("field.carouselDots"),
  help: t("field.carouselDots.help"),
  options: optionsOf("field.carouselDots.", CAROUSEL_DOTS),
} as const satisfies FieldDef;

/** How one slide can give way to the next (#1543): the strip slides, or the slides fade. */
export const CAROUSEL_CHANGES = ["slide", "fade"] as const;

/**
 * The strip while its slides fade (#1543), which the script says with `data-fading`: every slide in
 * one place, as tall as the tallest, and those out of view (`inert`) see-through. Without the script
 * it stays a strip that scrolls. A slide not reached yet waits far to the left (`data-waiting`), so
 * its pictures aren't loaded with the first one's. Nothing fades until the first move
 * (`data-current`), or the other slides would be seen fading out as the page opens. A finger still
 * scrolls the page and pinches to zoom; sideways is the script's swipe. Aimed at the strip's
 * children, whatever they are.
 */
const FADING_CLASSES =
  "data-fading:grid data-fading:touch-pan-y data-fading:touch-pinch-zoom data-fading:grid-cols-[minmax(0,1fr)] data-fading:overflow-hidden data-fading:*:col-start-1 data-fading:*:row-start-1 data-fading:*:inert:opacity-0 data-fading:*:data-waiting:-translate-x-[9999px] motion-safe:group-data-[current]/carousel:*:transition-opacity motion-safe:group-data-[current]/carousel:*:duration-500";

/**
 * What a slide as wide as the strip needs, on the strip's own child: a `<div>`, which the script gives
 * `role="group"`, or a `<figure>`, whose own role it keeps (#1156).
 */
export const CAROUSEL_SLIDE_CLASSES = "flex shrink-0 basis-full snap-start";

/**
 * On what holds a carousel's own buttons, which are too close together for a whole ring: it stops at
 * its dark line, so it's never over the next one.
 */
const CLOSE_RING = "[--wf-ring-reach:4px]";

/**
 * The carousel's dots, hidden until the script runs: one, which it copies for each place the arrows
 * stop, names ("Slide 2 of 5") and marks. A ring in the text's colour, so it shows on any
 * background; the one in view is filled and wider, not told by colour alone.
 */
function Dots({ siteText }: { readonly siteText: SiteText }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a named group of buttons, not a <fieldset> of form controls.
    <div
      className={`flex flex-wrap items-center justify-center gap-0.5 ${CLOSE_RING}`}
      data-wf-carousel-dots=""
      data-label-one={siteText("siteText.goToSlide", { n: "{n}", total: "{total}" })}
      data-label-several={siteText("siteText.goToSlides", {
        from: "{from}",
        to: "{to}",
        total: "{total}",
      })}
      role="group"
      aria-label={siteText("siteText.chooseSlide")}
      hidden
    >
      <IconButton
        size="small"
        before="group/dot"
        className="md:w-6"
        aria-label={siteText("siteText.chooseSlide")}
      >
        <span className="size-2.5 rounded-full border-2 border-current group-aria-[current=true]/dot:w-5 group-aria-[current=true]/dot:bg-current" />
      </IconButton>
    </div>
  );
}

/** The row of a carousel's own buttons. */
const ROW_CLASSES = `flex items-center justify-end gap-1 ${CLOSE_RING}`;

/**
 * What lets buttons drawn some other way be over the slides, and the slides' links still be clicked
 * between them: the strip is under what comes before it, and only the buttons take a click. The two
 * are in a box of their own, so half way down it is half way down the slides, whatever row or dots
 * there are. The row is over that box, so none of the others covers the button that stops the slides.
 *
 * What's round the button the keyboard is on is seen, whatever its own classes say: arrows that
 * show only under the pointer are often in a box that does.
 */
const OVER_SLIDES = {
  box: "relative isolate",
  strip: "-z-1",
  row: "relative z-1",
  controls: "pointer-events-none [&_a]:pointer-events-auto [&_:has(:focus-visible)]:opacity-100!",
} as const;

/**
 * The markup `webforge.js`'s "carousel" behaviour reads, around any children, each child a slide
 * (#1646): a named region, the buttons' row, the strip that swipes and scrolls by itself without
 * the script, and the line that says which slide shows. A component that draws it names the
 * behaviour in its `behaviours`. The strip clips what's in it, so a menu that opens inside a slide
 * would be cut at its edge.
 *
 * Called, not drawn as `<CarouselFrame>`: a component's Appearance and Advanced options go on its
 * output's root element, and are dropped when the root is another component.
 */
export function carouselFrame({
  label,
  siteText,
  className = "",
  layout,
  autoplayMs,
  step,
  dots = "none",
  change = "slide",
  controls,
  stacked = false,
  strip,
  children,
}: {
  /** What screen readers call it. Never empty: a nameless region is no landmark (axe). */
  readonly label: string;
  readonly siteText: SiteText;
  /** Classes beside its own: its space outside. */
  readonly className?: string;
  /** Its layout's name, as `data-layout`, for its slides' `group-data-[layout=…]/carousel:`. */
  readonly layout?: string;
  /** How long each slide shows before it moves on by itself, in ms; without it, it never does. */
  readonly autoplayMs?: number | undefined;
  /**
   * `item` for buttons that move by one slide with several in view (a row of pictures); without
   * it they move by what's in view.
   */
  readonly step?: "item";
  /** Where its dots go, if it has any. */
  readonly dots?: (typeof CAROUSEL_DOTS)[number];
  readonly change?: (typeof CAROUSEL_CHANGES)[number];
  /** Its buttons drawn some other way, over the slides if need be, and which arrows are in them. */
  readonly controls?:
    | { readonly arrows: ReadonlySet<"previous" | "next">; readonly children: ReactNode }
    | undefined;
  /** For a canvas that draws it whole: each slide under the last, as no one can move the strip there. */
  readonly stacked?: boolean;
  /** The strip's classes in place of its own space between slides and its round corners. */
  readonly strip?: string;
  readonly children: ReactNode;
}) {
  const pause =
    autoplayMs === undefined ? null : (
      <PauseButton
        group="carousel"
        attribute="data-wf-carousel-play"
        stopLabel={siteText("siteText.stopSlides")}
        startLabel={siteText("siteText.startSlides")}
      />
    );
  const previous =
    controls?.arrows.has("previous") === true ? null : (
      <IconButton
        size="small"
        data-wf-carousel-previous=""
        aria-label={siteText("siteText.previousSlide")}
      >
        <StrokeIcon path={PREVIOUS_ICON} turns />
      </IconButton>
    );
  const next =
    controls?.arrows.has("next") === true ? null : (
      <IconButton size="small" data-wf-carousel-next="" aria-label={siteText("siteText.nextSlide")}>
        <StrokeIcon path={NEXT_ICON} turns />
      </IconButton>
    );
  // The rotation button comes first (APG).
  const row = (
    <>
      {pause}
      {previous}
      {dots === "above" ? <Dots siteText={siteText} /> : null}
      {next}
    </>
  );
  const hasRow = pause !== null || previous !== null || next !== null || dots === "above";
  const [space, corners] = strip === undefined ? ["gap-4", " rounded-box"] : [strip, ""];
  const stripClasses = stacked
    ? // Not a column of flex: a slide's own width (`basis-80`) would be its height there.
      `relative grid grid-cols-[minmax(0,1fr)] ${space}${corners}`
    : `relative flex snap-x snap-mandatory ${space} overflow-x-auto scroll-smooth${corners} motion-reduce:scroll-auto`;
  // Focusable, so the keyboard can scroll it without the script too. Positioned, so it clips the
  // names hidden in its slides: they'd widen the page (#2973).
  const track = (
    // biome-ignore lint/a11y/useSemanticElements: a named strip of slides, not a <fieldset> of form controls.
    <div
      className={`${RING_CLASS} ${stripClasses}${change === "fade" && !stacked ? ` ${FADING_CLASSES}` : ""}${controls === undefined ? "" : ` ${OVER_SLIDES.strip}`}`}
      data-wf-carousel-track=""
      role="group"
      aria-label={siteText("siteText.slides")}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region the keyboard must reach (axe's scrollable-region-focusable).
      tabIndex={0}
    >
      {children}
    </div>
  );
  return (
    // A labelled <section> is a region landmark: the carousel's own, named by its label.
    <section
      className={`site-carousel group/carousel space-y-3${className === "" ? "" : ` ${className}`}`}
      aria-roledescription={siteText("siteText.carousel")}
      aria-label={label}
      data-layout={layout}
      data-wf-carousel=""
      data-slide-label={siteText("siteText.slide")}
      data-slide-of={siteText("siteText.slideOf", { n: "{n}", total: "{total}" })}
      data-slides-of={siteText("siteText.slidesOf", {
        from: "{from}",
        to: "{to}",
        total: "{total}",
      })}
      data-interval={autoplayMs}
      data-wf-carousel-step={step}
      data-wf-carousel-fade={change === "fade" ? "" : undefined}
    >
      {/* Shown by the script, which makes them work. */}
      {hasRow ? (
        <div
          className={`${ROW_CLASSES}${controls === undefined ? "" : ` ${OVER_SLIDES.row}`}`}
          data-wf-carousel-controls=""
          hidden
        >
          {row}
        </div>
      ) : null}
      {controls === undefined ? (
        track
      ) : (
        <div className={OVER_SLIDES.box}>
          <div className={OVER_SLIDES.controls} data-wf-carousel-controls="" hidden>
            {controls.children}
          </div>
          {track}
        </div>
      )}
      {dots === "under" ? <Dots siteText={siteText} /> : null}
      <p className="sr-only" data-wf-carousel-status="" aria-live="polite" />
    </section>
  );
}
