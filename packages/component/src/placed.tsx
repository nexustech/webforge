import type { ReactNode } from "react";
import type { LinkValue, PictureValue, RichTextValue } from "./contract.js";

// What needs the site's files or pages is never given to a component (ADR 0028 point 7): it draws a
// place for each, which holds the field's name and nothing else, and Webforge fills those in after
// the draw (`filledDrawing`, in site-components), so one draw serves every page.

/** The kinds of field a component only ever has a place for. */
type PlacedKind = "richtext" | "media" | "link";

export const isPlacedKind = (kind: string | undefined): kind is PlacedKind =>
  kind === "richtext" || kind === "media" || kind === "link";

/** The field each value is of, by its place's name: kept here, so a component can only place it. */
const fieldOf = new WeakMap<object, { readonly kind: PlacedKind; readonly name: string }>();

/** What a component gets for the place `name` of a field of `kind`: an object React refuses to print. */
export function placedOf(kind: PlacedKind, name: string): object {
  const value = Object.freeze({});
  fieldOf.set(value, { kind, name });
  return value;
}

/**
 * The attribute a place says its field by. site-components' `HOLE_ATTRIBUTE` is the same, which a
 * test holds: this package loads nothing but React.
 */
const HOLE = "data-wf-field";

/**
 * What an empty picture or link names, which no field can be called: the editor shows its hint
 * there. site-components' `NO_FIELD`, which a test holds equal.
 */
const NO_FIELD = "-";

/**
 * The attribute that asks for one of Webforge's own scripts (#2164): site-components'
 * `BEHAVIOUR_ATTRIBUTE`, which a test holds equal.
 */
const BEHAVIOUR = "data-wf-behaviour";

/** The attribute for `value`, which `helper` takes only from a field of `kind`. */
function holeOf(value: object, kind: PlacedKind, helper: string): { readonly [HOLE]: string } {
  const field = fieldOf.get(value);
  if (field?.kind !== kind) {
    throw new TypeError(`${helper} shows the value of a ${kind} field only`);
  }
  return { [HOLE]: field.name };
}

/**
 * What gives back the link styles, paragraph gaps and list markers that Tailwind's base styles take
 * away, and a quotation's line. The gaps and markers are site-components' `BODY_TEXT_CLASSES`
 * (typography.tsx) and the line is the theme's (`QUOTATION_RULE`), written out, as this package
 * loads nothing but React; tests hold each equal. Links take the colour of the
 * text round them, whatever the theme says, as a component can be on any colour.
 */
const TEXT_CLASSES =
  "[&_a]:underline [&_a]:[color:currentColor] [&_p+p]:mt-4 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_blockquote]:my-4 [&_blockquote]:border-s-4 [&_blockquote]:ps-6";

/** The contract's `RichText`: a `display: contents` wrapper, as site-components' own has. */
export function PlacedRichText({ value }: { readonly value: RichTextValue | undefined }) {
  if (value === undefined) return null;
  return <div {...holeOf(value, "richtext", "RichText")} className={`contents ${TEXT_CLASSES}`} />;
}

/** The contract's `Picture`. */
export function PlacedPicture({
  value,
  className,
  sizes,
  enlarge = false,
}: {
  readonly value: PictureValue | undefined;
  readonly className?: string;
  readonly sizes?: string;
  readonly enlarge?: boolean;
}) {
  const hole = value === undefined ? { [HOLE]: NO_FIELD } : holeOf(value, "media", "Picture");
  const asked = enlarge ? { [BEHAVIOUR]: "lightbox" } : {};
  // biome-ignore lint/a11y/useAltText: the person's own alt text comes with the picture.
  return <img {...hole} {...asked} className={className} sizes={sizes} />;
}

/** The contract's `Link`. */
export function PlacedLink({
  value,
  className,
  children,
}: {
  readonly value: LinkValue | undefined;
  readonly className?: string;
  readonly children?: ReactNode;
}) {
  const hole = value === undefined ? { [HOLE]: NO_FIELD } : holeOf(value, "link", "Link");
  return (
    <a {...hole} className={className}>
      {children}
    </a>
  );
}

/** A mark of the part `name`, with what's asked of it, as `BEHAVIOUR_ATTRIBUTE` is read. */
const partOf = (...words: readonly (string | false)[]) => ({
  [BEHAVIOUR]: words.filter((word) => word !== false).join(" "),
});

/** The contract's `Carousel`. */
export function PlacedCarousel({
  label,
  className,
  dots,
  change,
  autoplay,
  controls,
  children,
}: {
  readonly label: string;
  readonly className?: string;
  readonly dots?: "above" | "under";
  readonly change?: "slide" | "fade";
  readonly autoplay?: 5 | 7 | 10;
  readonly controls?: ReactNode;
  readonly children?: ReactNode;
}) {
  const options = [
    dots !== undefined && `dots-${dots}`,
    change === "fade" && "fade",
    autoplay !== undefined && `autoplay-${autoplay}`,
  ];
  const hasControls = controls !== undefined && controls !== null && controls !== false;
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: Webforge names its own region by it.
    <div {...partOf("carousel", ...options)} aria-label={label} className={className}>
      {hasControls ? <div {...partOf("carousel-controls")}>{controls}</div> : null}
      {children}
    </div>
  );
}

type PartProps = { readonly className?: string; readonly children?: ReactNode };

/** The contract's `Slide`. */
export function PlacedSlide({ className, children }: PartProps) {
  return (
    <div {...partOf("slide")} className={className}>
      {children}
    </div>
  );
}

/** The contract's `CarouselButton`. */
export function PlacedCarouselButton({
  goes,
  className,
  children,
}: PartProps & { readonly goes: "previous" | "next" }) {
  return (
    <button type="button" {...partOf(goes)} className={className}>
      {children}
    </button>
  );
}

/** The contract's `Tabs`. */
export function PlacedTabs({ className, children }: PartProps) {
  return (
    <div {...partOf("tabs")} className={className}>
      {children}
    </div>
  );
}

/** The contract's `Tab`. */
export function PlacedTab({ label, className, children }: PartProps & { readonly label: string }) {
  return (
    <div {...partOf("tab")} className={className}>
      <p {...partOf("tab-label")}>{label}</p>
      {children}
    </div>
  );
}
