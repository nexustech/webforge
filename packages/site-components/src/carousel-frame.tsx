import type { SiteText } from "@webforge/i18n/site-text";
import type { ReactNode } from "react";
import { PauseButton } from "./pause-button.js";
import { StrokeIcon } from "./stroke-icon.js";
import { BUTTON_CLASSES } from "./typography.js";

const PREVIOUS_ICON = "m15 18-6-6 6-6";
const NEXT_ICON = "m9 18 6-6-6-6";

/**
 * What a slide as wide as the strip needs, on the strip's own child. That child must be a `<div>`:
 * the script gives it `role="group"`, which a `<figure>` with a caption may not take (#1156).
 */
export const CAROUSEL_SLIDE_CLASSES = "flex shrink-0 basis-full snap-start";

/**
 * The markup `webforge.js`'s "carousel" behaviour reads, around any children, each child a slide
 * (#1646): a named region, the buttons' row, the strip that swipes and scrolls by itself without
 * the script, and the line that says which slide shows. A component that draws it names the
 * behaviour in its `behaviours`.
 */
export function CarouselFrame({
  label,
  siteText,
  className = "",
  layout,
  autoplayMs,
  step,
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
  readonly children: ReactNode;
}) {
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
    >
      {/* Shown by the script, which makes them work; the rotation button comes first (APG). */}
      <div className="flex items-center justify-end gap-1" data-wf-carousel-controls="" hidden>
        {autoplayMs === undefined ? null : (
          <PauseButton
            group="carousel"
            attribute="data-wf-carousel-play"
            stopLabel={siteText("siteText.stopSlides")}
            startLabel={siteText("siteText.startSlides")}
          />
        )}
        <button
          type="button"
          className={BUTTON_CLASSES.iconSmall}
          data-wf-carousel-previous=""
          aria-label={siteText("siteText.previousSlide")}
        >
          <StrokeIcon path={PREVIOUS_ICON} />
        </button>
        <button
          type="button"
          className={BUTTON_CLASSES.iconSmall}
          data-wf-carousel-next=""
          aria-label={siteText("siteText.nextSlide")}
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
        aria-label={siteText("siteText.slides")}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region the keyboard must reach (axe's scrollable-region-focusable).
        tabIndex={0}
      >
        {children}
      </div>
      <p className="sr-only" data-wf-carousel-status="" aria-live="polite" />
    </section>
  );
}
