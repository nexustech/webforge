import { optionsOf, t } from "@webforge/i18n/components";
import {
  type Breakpoint,
  isResponsiveValue,
  type Responsive,
  resolveResponsive,
} from "@webforge/model";
import { APPEARANCE_GROUP, gradientLayerClasses } from "./appearance.js";
import { Picture, placedImage, placedPicture } from "./picture.js";
import { drawsPictureBehind } from "./picture-behind.js";
import type { FieldDef, RenderContext } from "./schema.js";
import type { TextOn } from "./text-on-background.js";

/** How strongly the overlay covers a section's background image, weakest first (ST-5). */
export const OVERLAYS = ["0", "20", "40", "60", "80"] as const;

/**
 * The Hero's overlay before it had a choice (HH-3): Neutral at 70%, between Strong and Very strong.
 * Format 21 gives it to every Hero saved before, so it looks as it did; it isn't offered.
 */
const KEPT_OVERLAY = "70";

type Overlay = (typeof OVERLAYS)[number] | typeof KEPT_OVERLAY;
const DRAWN_OVERLAYS: readonly Overlay[] = [...OVERLAYS, KEPT_OVERLAY];

/** The overlay's colour: the theme's page colour (`base-100`) or its neutral one. */
const OVERLAY_COLORS = ["base", "neutral"] as const;
type OverlayColor = (typeof OVERLAY_COLORS)[number];

/**
 * A new section's overlay, and the one a value it doesn't know falls back to: strong, in the
 * page's colour. For a section given an image without the Edit panel (a document, an AI app's
 * command); the panel starts a first image's overlay at what the site's theme needs (ST-9).
 */
export const BACKGROUND_DEFAULTS = { overlay: "60", overlayColor: "base" } as const;

/** The overlay's controls: in the Style tab's Appearance group, beside the background colour (2.22). */
const IN_GROUP = { group: "style", optionGroup: APPEARANCE_GROUP } as const;

/**
 * A section's background image (2.26, ST-5): an image from Media behind its content (in the
 * Content tab, as images are content), with its focal point kept in view, and an overlay over it
 * in the theme's page or neutral colour, so the text on it stays readable. The same on every
 * section (defineSection's frame); its classes come from {@link backgroundClasses}, and
 * {@link SectionBackground} draws the image and overlay.
 */
export const BACKGROUND_FIELDS = {
  backgroundImage: {
    kind: "media",
    label: t("field.backgroundImage"),
    help: t("field.backgroundImage.help"),
    // An image is content (C4): Content mode can swap it, as it can the Hero's.
    group: "content",
  },
  overlay: {
    kind: "slider",
    label: t("field.overlay"),
    help: t("field.overlay.help"),
    ...IN_GROUP,
    // Its kept step in its place, between Strong and Very strong, shown only while it's the value.
    steps: OVERLAYS.flatMap((value) => [
      ...(value === "80"
        ? [{ label: t(`field.overlay.${KEPT_OVERLAY}`), value: KEPT_OVERLAY, kept: true as const }]
        : []),
      { label: t(`field.overlay.${value}`), value },
    ]),
  },
  overlayColor: {
    kind: "select",
    label: t("field.overlayColor"),
    ...IN_GROUP,
    options: optionsOf("field.overlayColor.", OVERLAY_COLORS),
  },
} as const satisfies Readonly<Record<string, FieldDef>>;

/** The names of {@link BACKGROUND_FIELDS}, which a section using them mustn't declare itself. */
export const BACKGROUND_FIELD_NAMES = Object.keys(BACKGROUND_FIELDS) as readonly (
  | "backgroundImage"
  | "overlay"
  | "overlayColor"
)[];

/** The background fields' values among a section's, as its render or the document has them. */
type BackgroundValues = {
  readonly backgroundImage?: unknown;
  readonly overlay?: unknown;
  readonly overlayColor?: unknown;
  readonly [field: string]: unknown;
};

/** The overlay's strength and colour, the defaults for a value it doesn't know. */
export function overlayOf(values: BackgroundValues): {
  readonly opacity: Overlay;
  readonly color: OverlayColor;
} {
  return {
    opacity: DRAWN_OVERLAYS.find((each) => each === values.overlay) ?? BACKGROUND_DEFAULTS.overlay,
    color:
      OVERLAY_COLORS.find((each) => each === values.overlayColor) ??
      BACKGROUND_DEFAULTS.overlayColor,
  };
}

/**
 * Each overlay's classes, written out whole so the site's stylesheet finds them in the pages. Over
 * the neutral colour, the section's text takes neutral's content colour.
 */
const OVERLAY_CLASSES: Readonly<Record<OverlayColor, Readonly<Record<Overlay, string>>>> = {
  base: {
    "0": "",
    "20": "bg-base-100/20",
    "40": "bg-base-100/40",
    "60": "bg-base-100/60",
    "70": "bg-base-100/70",
    "80": "bg-base-100/80",
  },
  neutral: {
    "0": "",
    "20": "bg-neutral/20",
    "40": "bg-neutral/40",
    "60": "bg-neutral/60",
    "70": "bg-neutral/70",
    "80": "bg-neutral/80",
  },
};

/**
 * The overlay's own layer's classes, "" for none, and the text's colour over it: neutral's content
 * colour over the neutral colour, the page's own over the page's. For a section that draws its own
 * picture under the overlay fields (the Hero's, HH-3).
 */
export function overlayLayer(values: BackgroundValues): {
  readonly layer: string;
  readonly text: string;
  /** The overlay's colour as a background, for the section where it has no picture. */
  readonly ground: string;
  /**
   * An outlined (or text link) button's colour in the text's, its hover in the overlay's: daisyUI's
   * `--btn-color` and `--btn-fg`, so it reads on the picture as the text does (HH-5).
   */
  readonly button: string;
} {
  const { opacity, color } = overlayOf(values);
  const neutral = color === "neutral";
  return {
    layer: OVERLAY_CLASSES[color][opacity],
    text: neutral ? "text-neutral-content" : "text-base-content",
    ground: neutral ? "bg-neutral" : "bg-base-100",
    button: neutral
      ? "[--btn-color:var(--color-neutral-content)] [--btn-fg:var(--color-neutral)]"
      : "[--btn-color:var(--color-base-content)] [--btn-fg:var(--color-base-100)]",
  };
}

/** Whether `values` place a background image. */
export const hasBackground = (values: BackgroundValues) =>
  placedImage(values.backgroundImage) !== undefined;

/**
 * The frame's classes for its background, or "" for none: a stacking context the image and overlay sit at the back of, cut to the section; over the
 * neutral colour, its content colour for the text.
 */
export function backgroundClasses(values: BackgroundValues): string {
  if (!hasBackground(values)) return "";
  const text = backgroundText(values);
  return `relative isolate overflow-hidden${text === undefined ? "" : ` text-${text}`}`;
}

/**
 * The text colour a section's background image gives its text, as a colour ref: over the neutral
 * colour, neutral's content colour; `undefined` without an image, or over the base colour.
 */
function backgroundText(values: BackgroundValues): "neutral-content" | undefined {
  return hasBackground(values) && overlayOf(values).color === "neutral"
    ? "neutral-content"
    : undefined;
}

/**
 * The colour a section draws its text in, as a colour ref: its frame's `own` (`sectionText`), else
 * its picture's; `undefined` for the page's. For the boxes in it (#2965) and a Header joined to it.
 */
export function sectionTextColour(
  own: string | undefined,
  values: BackgroundValues,
): string | undefined {
  return own ?? backgroundText(values);
}

/**
 * The text a section's frame or its picture gives what's in it, and what that's on (#2979): `text`
 * is {@link sectionTextColour}'s, `ground` the theme colour its frame fills it with, and `covered`
 * whether a picture's overlay is behind its text (`coversBackground`), whose colour it then takes
 * without one of its own: a Hero's picture set in from the edges (#1637).
 */
export const sectionTextOn = (
  text: string | undefined,
  ground: string | undefined,
  covered: boolean,
  values: BackgroundValues,
): TextOn => {
  if (!covered) return { text: text ?? "base-content", on: ground ?? "base-100", by: "frame" };
  return overlayOf(values).color === "neutral"
    ? { text: text ?? "neutral-content", on: "neutral", by: "picture" }
    : { text: text ?? "base-content", on: "base-100", by: "picture" };
};

/**
 * The background image and its overlay, behind the section's content (2.26): a responsive
 * `<picture>` (WebP with a JPEG or PNG fallback, X2), loaded lazily below the fold and at once in
 * the page's first section (`eager`), as the Hero's is, cut to the section with its focal point
 * kept in view, and no CSS `background-image`, so the image pipeline's sizes apply. Nothing when
 * there's no image, or it was deleted from Media.
 */
export function SectionBackground({
  values,
  context,
  eager = false,
}: {
  readonly values: BackgroundValues;
  readonly context: RenderContext;
  readonly eager?: boolean;
}) {
  const placed = placedImage(values.backgroundImage);
  const image = placedPicture(placed, context);
  if (image === null) return null;
  const overlay = overlayLayer(values).layer;
  const gradient = gradientLayerClasses(values);
  return (
    <>
      {/* Decorative, whatever alt text the image has: what the section says is in its content. */}
      <Picture
        image={image}
        alt=""
        sizes="100vw"
        spansWindow
        eager={eager}
        className="absolute inset-0 -z-10 h-full w-full object-cover"
      />
      {/* The gradient over the picture, its Gradient opacity showing it through (CT-12, CT-14). */}
      {gradient === "" ? null : (
        <div aria-hidden="true" className={`absolute inset-0 -z-10 ${gradient}`} />
      )}
      {overlay === "" ? null : (
        <div aria-hidden="true" className={`absolute inset-0 -z-10 ${overlay}`} />
      )}
    </>
  );
}

/**
 * The overlay a section's values draw, for the contrast check of its text over it (2.26: the
 * themes package's `overlayContrastIssue`), or `null` without a picture under it: its background
 * image, or, given the component, any picture it draws behind its content (the Hero's in _Image
 * behind the text_, HH-3). A reversed
 * section (2.4) is checked in the reversed colours, and its text in the colour it has on each
 * device: the person's (the Appearance group's Colour), else the one its frame `draws` for its
 * layout (`ComponentDef.sectionText`, #544: a Call to action Banner's `neutral-content`), else the
 * overlay colour's own.
 */
export function sectionOverlay(
  values: BackgroundValues,
  draws?: string,
  component?: Parameters<typeof drawsPictureBehind>[0],
): {
  readonly color: OverlayColor;
  readonly opacity: number;
  readonly inverse: boolean;
  readonly text: readonly (string | undefined)[];
} | null {
  const placed =
    component === undefined ? hasBackground(values) : drawsPictureBehind(component, values);
  if (!placed) return null;
  const { opacity, color } = overlayOf(values);
  return {
    color,
    opacity: Number(opacity) / 100,
    inverse: values.colors === "inverse",
    text: textColorsOf(values.lookColor).map((ref) => ref ?? draws),
  };
}

/**
 * A section's text colour on each device, from its Appearance group's Colour (set once or per
 * device): a colour ref, or `undefined` where it keeps its own ("default", or none).
 */
function textColorsOf(value: unknown): (string | undefined)[] {
  const one = (each: unknown) =>
    typeof each === "string" && each !== "default" ? each : undefined;
  if (!isResponsiveValue(value as Responsive<unknown>)) return [one(value)];
  const devices: readonly Breakpoint[] = ["mobile", "tablet", "desktop"];
  return devices.map((device) => one(resolveResponsive(value as Responsive<unknown>, device)));
}
