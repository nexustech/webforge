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
 * away. The gaps and markers are site-components' `BODY_TEXT_CLASSES` (typography.tsx), written out,
 * as this package loads nothing but React; a test holds the two equal. Links take the colour of the
 * text round them, whatever the theme says, as a component can be on any colour.
 */
const TEXT_CLASSES =
  "[&_a]:underline [&_a]:[color:currentColor] [&_p+p]:mt-4 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6";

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
