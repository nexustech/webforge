import { optionsOf, t } from "@webforge/i18n/components";
import { PADDED_COLUMN_CLASS, resolveResponsive, responsiveBoxOf } from "@webforge/model";
import type { ReactNode } from "react";
import { gradientLayerClasses } from "../appearance.js";
import { overlayLayer } from "../background.js";
import { boxTokenPixels } from "../box-classes.js";
import { useByText } from "../box-text.js";
import type { ComponentDef } from "../component-def.js";
import { drawnFrame, FRAME_FIELD, FramedPicture } from "../device-frame.js";
import {
  CONTENT_WIDTH_PX,
  type ContentWidth,
  contentWidthClass,
  defineSection,
  PLAIN_TEXT_FIELD,
  SECTION_PADDING,
  sectionPadding,
  smallLineField,
  TITLE_FIELD,
} from "../frame.js";
import { isWorkedOut } from "../on-ground.js";
import { overlayOf } from "../overlay.js";
import { Picture, pictureField, pictureRatio, pictureToDraw, placedImage } from "../picture.js";
import { ButtonLink, drawsButton, SectionLead, SectionTitle, SmallLine } from "../typography.js";
import { imageSizes, widen } from "./column-layouts.js";
import { NewsletterForm, SIGN_UP_COLLECTS, SIGN_UP_DEFAULTS, SIGN_UP_FIELDS } from "./forms.js";
import { IMAGE_SHAPE } from "./image-shapes.js";

/** How wide a Hero's picture beside its text is at most, at any content width: `max-w-xl`. */
const BESIDE_PX = 576;
/** The picture beside the text on Desktop, above it on a tablet and a phone: `lg:flex-row-reverse`. */
const BESIDE_FROM_DESKTOP = { $responsive: { desktop: "equal", tablet: "stacked" } } as const;

/** Where a Hero's text sits: centred, or on the left. */
const HERO_ALIGNMENTS = ["centre", "left"] as const;
const HERO_LAYOUTS = ["split", "centred", "background", "minimal"] as const;
/** How tall the Hero is (HH-4): as its content, most of the window, or all of it. */
const HERO_HEIGHTS = ["fit", "tall", "screen"] as const;
type HeroHeight = (typeof HERO_HEIGHTS)[number];

/** The ways an image fits (#1587, #1588) in each layout that has a choice, the first its default. */
const IMAGE_FITS = {
  split: ["own", "half"],
  background: ["edge", "inset"],
} as const satisfies Partial<Record<(typeof HERO_LAYOUTS)[number], readonly string[]>>;
const HERO_IMAGE_FITS = [...IMAGE_FITS.split, ...IMAGE_FITS.background] as const;
/** How a Hero's image is drawn (#1587, #1588): see {@link heroImageFit}. */
export type HeroImageFit = (typeof HERO_IMAGE_FITS)[number];

/** The ways an image fits in the layout `variant`: none where the layout decides. */
const imageFitsIn = (variant: unknown): readonly HeroImageFit[] | undefined =>
  variant === "split" || variant === "background" ? IMAGE_FITS[variant] : undefined;

/**
 * How a Hero with `values` (its defaults in them) draws its image, or `undefined` where its layout
 * decides, or it has none: beside the text, `own` shape or filling its `half`; behind the text,
 * `edge` to edge or `inset` as a card. A value kept from the other layout draws as this layout's
 * first, as the Edit panel shows it.
 */
export function heroImageFit(values: Readonly<Record<string, unknown>>): HeroImageFit | undefined {
  const fits = imageFitsIn(values.variant);
  if (fits === undefined || placedImage(values.image) === undefined) return undefined;
  return fits.find((fit) => fit === values.imageFit) ?? fits[0];
}

/**
 * Whether a Hero with `values` can draw a frame round its image (#1636): it has one, at its own
 * shape, beside the text or below it.
 */
const framesImage = (values: Readonly<Record<string, unknown>>): boolean =>
  placedImage(values.image) !== undefined &&
  (values.variant === "centred" || heroImageFit(values) === "own");

/**
 * Where an image that fills its half (#1587) is, from top to bottom: the whole section, or below
 * the room of the Header joined to it.
 */
const HALF_HEIGHT = "md:top-0 md:h-full";
const HALF_UNDER_HEADER = "md:top-(--wf-header-h) md:h-[calc(100%-var(--wf-header-h))]";

/**
 * A word longer than its line is broken: beside an image that fills its half it would run under
 * the image, and in an inset one's card it would be cut at the edge.
 */
const LONG_WORDS = "wrap-anywhere";

/** Between the text and the image that fills the other half (#1587), in pixels. */
const HALF_GAP_PX = 40;

/**
 * The gap between the text's half of its column and an image that fills the section's other half
 * (#1587), on each device. The column's middle is off the section's, to the right, by half of what
 * its left padding has over its right, so the gap is that much wider and the text never runs under
 * the image. Always in px, the default too: the Hero's `followsPadding` says so, and the canvas
 * lays such a class over its CSS at once, while a handle is dragged.
 */
function halfGapClasses(padding: unknown): string[] {
  const stored = responsiveBoxOf(padding);
  const sizes = boxTokenPixels("padding");
  const gap = (device: "tablet" | "desktop") => {
    const box = resolveResponsive(stored, device);
    const px = (side: "left" | "right") => {
      const size = box[side];
      if (size === undefined) return SECTION_PADDING[side] * 4;
      return typeof size === "number" ? size : sizes[size];
    };
    return `pr-[${HALF_GAP_PX + Math.max(0, Math.ceil((px("left") - px("right")) / 2))}px]`;
  };
  const [tablet, desktop] = [gap("tablet"), gap("desktop")];
  return [`md:${tablet}`, ...(desktop === tablet ? [] : [`lg:${desktop}`])];
}

/** The `sizes` of an inset image (#1588): the window less its margins, `m-4` and `lg:m-6`. */
const INSET_SIZES = "(min-width: 1024px) calc(100vw - 48px), calc(100vw - 32px)";

/** Taller than most Heroes that fit their content, in pixels, which {@link halfSizes} asks for. */
const HALF_FIT_PX = 640;
/** An image above its text on a phone: its width ÷ its height, `aspect-4/3`. */
const PHONE_RATIO = IMAGE_SHAPE.landscape.ratio;

/**
 * The `sizes` of an image that fills its half (#1587), its own shape `ratio`: cropped to fill a
 * tall half, it shows wider than the half, by the Hero's height. A Hero as tall as its content has
 * a height no page knows until it's drawn, so it asks for {@link HALF_FIT_PX}'s.
 */
function halfSizes(height: HeroHeight, ratio: number): string {
  const tall =
    height === "fit"
      ? `${Math.ceil(HALF_FIT_PX * ratio)}px`
      : `${widen(height === "tall" ? 70 : 100, ratio)}vh`;
  return `(min-width: 768px) max(50vw, ${tall}), ${widen(100, Math.max(1, ratio / PHONE_RATIO))}vw`;
}

/**
 * Where a Whole screen Hero is (HH-4): anywhere it keeps the whole window; first on its page,
 * under a Header with its own band, or with a Header joined to it, it leaves the room of what's
 * above it.
 */
type HeroPlace = "free" | "belowHeader" | "joined";

/**
 * The least height of a Whole screen Hero that's first on its page (#1489), floored or not: the
 * window less where it starts, which `joined.js` measures (`--wf-above-h`, the canvas too). Until
 * then, an estimate: an Announcement bar above the Header (`--wf-bar-h`, {@link BAR_ESTIMATE}),
 * and the Header's band (`--wf-header-h`, its own estimate) unless the Header is joined to it.
 * Written out whole, as Tailwind finds classes so.
 */
const FIRST_SCREEN: Readonly<Record<Exclude<HeroPlace, "free">, readonly [string, string]>> = {
  belowHeader: [
    "min-h-[max(28rem,calc(var(--wf-viewport-h,100svh)_-_var(--wf-above-h,calc(var(--wf-bar-h,0px)_+_var(--wf-header-h,0px)))))]",
    "min-h-[calc(var(--wf-viewport-h,100svh)_-_var(--wf-above-h,calc(var(--wf-bar-h,0px)_+_var(--wf-header-h,0px))))]",
  ],
  joined: [
    "min-h-[max(28rem,calc(var(--wf-viewport-h,100svh)_-_var(--wf-above-h,var(--wf-bar-h,0px))))]",
    "min-h-[calc(var(--wf-viewport-h,100svh)_-_var(--wf-above-h,var(--wf-bar-h,0px)))]",
  ],
};

/**
 * An Announcement bar's height, one line of small text with its padding (2.25 rem), where one is
 * above the page's `<main>`, with or without a Header after it (#1489); a bar placed on a page is
 * inside `<main>`, not above it: {@link FIRST_SCREEN}'s estimate before `joined.js` measures. Without
 * the script the bar is always shown, so the Hero ends within a few pixels of the window's foot
 * (more where the bar's text wraps).
 */
const BAR_ESTIMATE = "[:root:has([data-wf-announcement]~main)_&]:[--wf-bar-h:2.25rem]";

/**
 * Every class a Hero has only as its page's first section ({@link FIRST_SCREEN},
 * {@link BAR_ESTIMATE} and {@link HALF_UNDER_HEADER}), which the canvas compiles whatever the page (#1489): it collects a page's
 * classes without its Header, so it never draws the Hero first under one.
 */
export const FIRST_SCREEN_CLASSES: readonly string[] = [
  ...FIRST_SCREEN.belowHeader,
  ...FIRST_SCREEN.joined,
  BAR_ESTIMATE,
  ...HALF_UNDER_HEADER.split(" "),
];

/**
 * The Hero's least height (HH-4), never below its layout's floor (28 rem with its picture behind
 * the text), and always a minimum: content taller still shows whole. The window's height is the
 * canvas's in the editor (`--wf-viewport-h`, its frame growing with the page), the small viewport's
 * elsewhere, so a phone's toolbar doesn't hide its foot. First on its page, the Whole screen leaves
 * the room above it ({@link FIRST_SCREEN}): an Announcement bar's, and a Header's with its own band.
 */
function heroMinHeight(height: HeroHeight, floored: boolean, place: HeroPlace): string {
  if (height === "fit") return floored ? "min-h-[28rem]" : "";
  if (height === "tall") {
    return floored
      ? "min-h-[max(28rem,calc(var(--wf-viewport-h,100svh)*0.7))]"
      : "min-h-[calc(var(--wf-viewport-h,100svh)*0.7)]";
  }
  if (place !== "free") {
    const [withFloor, without] = FIRST_SCREEN[place];
    return `${floored ? withFloor : without} ${BAR_ESTIMATE}`;
  }
  return floored
    ? "min-h-[max(28rem,var(--wf-viewport-h,100svh))]"
    : "min-h-[var(--wf-viewport-h,100svh)]";
}

/** What a Hero has under its text (#1637): its buttons, or a form for an email address. */
const HERO_UNDER = ["buttons", "signup"] as const;
/** The fields of its buttons, hidden while the sign-up shows, and the sign-up's, until it does. */
const BUTTON_FIELDS = [
  "buttonLabel",
  "buttonLink",
  "secondButtonLabel",
  "secondButtonLink",
  "buttonNote",
] as const;

/** Where the Hero's text sits on its picture, from top to bottom (HH-6). */
const HERO_TEXT_PLACES = ["middle", "bottom"] as const;
const textPlaceClass = (place: (typeof HERO_TEXT_PLACES)[number]) =>
  place === "bottom" ? "items-end" : "items-center";

/**
 * How wide the Hero's title and text are (#1631): Narrow, a reading width, as every Hero's was;
 * or Wide, as wide as its Content width, at most Wide's own (about 1,150 px), as lines much longer
 * are hard to read (WCAG 1.4.8 suggests 80 characters).
 */
const HERO_TEXT_WIDTHS = ["narrow", "wide"] as const;

/** The Hero's copy at Wide (#1631): its section's content width, never wider than Wide's. */
const HERO_WIDE_TEXT = "w-full max-w-6xl";

/**
 * The cap of the Hero's `hero-content` at each content width (#1404): a section's, plus the 1rem
 * of padding daisyUI gives it on each side. So at a capped width its content lines up with other
 * sections' and the Header's, and on a phone that padding still gives the space it had.
 */
const HERO_CONTENT_WIDTH_CLASS: Readonly<Record<ContentWidth, string>> = {
  narrow: "max-w-[50rem]",
  medium: "max-w-[58rem]",
  wide: "max-w-[74rem]",
  full: "max-w-none",
};

/**
 * What a Hero says over its picture, in the overlay's text `colour`; not where the theme works the
 * text out (#3017), with no picture there: that one is on the section, as it's hovered as a whole.
 */
function OverlayText({
  colour,
  before,
  after,
  children,
}: {
  readonly colour: string;
  readonly before: string;
  readonly after: string;
  readonly children: ReactNode;
}) {
  const text = useByText(({ rest, hovered }) =>
    isWorkedOut(rest.text) || isWorkedOut(hovered.text) ? "" : colour,
  );
  return <div className={`${before}${text === "" ? "" : `${text} `}${after}`}>{children}</div>;
}

/**
 * The large opening section of a page: title, short text, a button and an image, in one of four
 * layouts (2.6): the image beside the text (the first, as Heroes were before), the text centred
 * with the image below, the image behind the text (its focal point kept in view), or text only.
 */
const hero = defineSection({
  label: t("section.hero"),
  icon: "layout-template",
  // Made to open a page: as the first section, it leads to the Header's Background (HH-1).
  opensPage: true,
  // Its title is the page's `<h1>` (`SectionTitle size="page"`).
  mainHeading: { field: "title" },
  studioSample: 1,
  name: "hero",
  // Its image field draws its own background, behind the text, under the overlay's fields (HH-3).
  background: "own",
  // There, the text is on the picture: its contrast can't be measured (#670).
  // Inset, the page shows round it, where a Header joined to the Hero would be (#1588).
  pictureBehind: [{ field: "image", variants: ["background"], inset: { imageFit: "inset" } }],
  category: t("category.heroes"),
  variants: HERO_LAYOUTS.map((value) => ({
    label: t(`field.heroLayout.${value}`),
    value,
    // Text only has no image; centred is always centred (#311). Its overlay shows only over its
    // picture behind the text (`pictureBehind`, HH-3); where its text sits, only in that layout
    // (HH-6).
    // Beside the picture, its text already has half the row: no Text width (#1631).
    ...(value === "minimal" ? { hides: ["image", "imageFit", "frame", "textPlace"] as const } : {}),
    ...(value === "centred" ? { hides: ["alignment", "imageFit", "textPlace"] as const } : {}),
    ...(value === "split" ? { hides: ["textPlace", "textWidth"] as const } : {}),
  })),
  fields: {
    title: TITLE_FIELD,
    eyebrow: smallLineField(t("field.eyebrow"), t("field.eyebrow.help")),
    text: PLAIN_TEXT_FIELD,
    under: {
      kind: "select",
      label: t("field.heroUnder"),
      // Beside the fields it brings up, and not a style that Paste Style would give another Hero.
      group: "content",
      help: t("field.heroUnder.help"),
      options: optionsOf("field.heroUnder.", HERO_UNDER),
    },
    buttonLabel: { kind: "text", label: t("field.buttonLabel") },
    buttonLink: { kind: "link", label: t("field.buttonLink"), button: "buttonLabel" },
    // A second button beside the first, empty until given text (HH-5). Its link is a button's, so
    // Site Check finds one with no link, and AI apps know its label, as the first's (#1256).
    secondButtonLabel: {
      kind: "text",
      label: t("field.secondButtonLabel"),
      help: t("field.secondButtonLabel.help"),
    },
    secondButtonLink: {
      kind: "link",
      label: t("field.secondButtonLink"),
      button: "secondButtonLabel",
    },
    buttonNote: smallLineField(t("field.buttonNote"), t("field.buttonNote.help")),
    // The Newsletter's own fields (#1637), with a button text of its own.
    signUpLabel: { kind: "text", label: t("field.buttonLabel") },
    ...SIGN_UP_FIELDS,
    alignment: {
      kind: "select",
      label: t("field.alignment"),
      options: optionsOf("field.alignment.", HERO_ALIGNMENTS),
    },
    image: pictureField(t("field.image")),
    // Once there's an image to fit (#1587, #1588); each layout offers its own two.
    imageFit: {
      kind: "select",
      label: t("field.imageFit"),
      help: t("field.imageFit.help"),
      options: optionsOf("field.imageFit.", HERO_IMAGE_FITS),
      offered: (values) => imageFitsIn(values.variant),
      shownWhen: (values) => placedImage(values.image) !== undefined,
    },
    // In either of two layouts, which no match on values says: Site Check has no need of it.
    frame: { ...FRAME_FIELD, shownWhen: framesImage },
    height: {
      kind: "select",
      label: t("field.heroHeight"),
      help: t("field.heroHeight.help"),
      options: optionsOf("field.heroHeight.", HERO_HEIGHTS),
    },
    textPlace: {
      kind: "select",
      label: t("field.heroTextPlace"),
      help: t("field.heroTextPlace.help"),
      options: optionsOf("field.heroTextPlace.", HERO_TEXT_PLACES),
    },
    // Just before Content width, in the Style tab, so the two widths read together (#1631).
    textWidth: {
      kind: "select",
      label: t("field.heroTextWidth"),
      help: t("field.heroTextWidth.help"),
      group: "style",
      options: optionsOf("field.heroTextWidth.", HERO_TEXT_WIDTHS),
    },
  },
  // Its buttons or its sign-up, whichever it draws (#1637); the others keep their values.
  hidesWhen: {
    ...Object.fromEntries(BUTTON_FIELDS.map((name) => [name, { when: { under: "signup" } }])),
    ...Object.fromEntries(
      ["signUpLabel", ...Object.keys(SIGN_UP_FIELDS)].map((name) => [
        name,
        { unless: { under: "signup" } },
      ]),
    ),
  },
  collects: { ...SIGN_UP_COLLECTS, when: { under: "signup" } },
  // Its layouts' widths before 3.21 were Wide, Medium (centred) and Narrow (text only); format 10
  // keeps those saved then.
  defaults: {
    title: t("starter.heroTitle"),
    eyebrow: "",
    text: t("starter.heroText"),
    under: "buttons",
    buttonLabel: t("starter.heroButton"),
    secondButtonLabel: "",
    buttonNote: "",
    signUpLabel: t("starter.newsletterButton"),
    ...SIGN_UP_DEFAULTS,
    alignment: "centre",
    imageFit: "own",
    frame: "none",
    height: "fit",
    textPlace: "middle",
    // A reading width, as every Hero's was, so a saved site draws as before (#1631).
    textWidth: "narrow",
    contentWidth: "wide",
    // Strong, the step nearest the 70% every Hero had, lighter so the picture shows (HH-3); in the
    // Neutral colour it had, so its text keeps its colour. Format 21 keeps 70% for those saved.
    overlay: "60",
    overlayColor: "neutral",
  },
  // The image behind the text fills the whole section, its padding too, behind its overlay, in the
  // overlay's colour without a picture. It doesn't use daisyUI's `hero` grid, whose grid areas
  // would keep the overlay inside the padding.
  // Its height (HH-4): as its content, Tall or Whole screen, the content centred from top to bottom.
  fillsWindow: (values) => values.height === "screen",
  // At Whole screen, the script that measures the Header above it (`joined.js`, HH-4).
  // With a sign-up, the check that a robot didn't send it at once, as every form has (3.7).
  behaviours: (values) => [
    ...(values.height === "screen" ? (["joined"] as const) : []),
    ...(values.under === "signup" ? (["form"] as const) : []),
  ],
  // What its frame fills it with, as data, for the contrast of text on it (#2935): its overlay's
  // colour behind the text, which shows until it has a picture.
  ownSurface: [
    { draws: { ground: "neutral" }, when: { variant: "background", overlayColor: "neutral" } },
    { draws: { ground: "base-100" }, when: { variant: "background" } },
    { draws: { ground: "base-200" } },
  ],
  followsPadding: (values) =>
    heroImageFit(values) === "half" ? halfGapClasses(values.padding) : [],
  // Its padding is round its text (#1587, #1588): the image reaches past it.
  paddedColumn: (values) => {
    const fit = heroImageFit(values);
    return fit === "half" || fit === "inset";
  },
  frame: (values, place) => {
    const fit = heroImageFit(values);
    const behind = values.variant === "background";
    const tall = heroMinHeight(
      values.height,
      behind,
      place?.belowHeader === true ? "belowHeader" : place?.joined === true ? "joined" : "free",
    );
    // The card stretches to the section's height, which leaves the Header's room as it does.
    if (fit === "inset") return `flex bg-base-100 ${tall}`;
    if (fit === "half") return `relative flex flex-col overflow-hidden bg-base-200 ${tall}`.trim();
    if (behind) {
      return `relative flex ${tall} ${textPlaceClass(values.textPlace)} justify-center overflow-hidden ${overlayLayer(values).ground}`;
    }
    if (values.variant === "minimal") {
      return tall === "" ? "bg-base-200" : `flex items-center bg-base-200 ${tall}`;
    }
    return tall === "" ? "hero bg-base-200" : `hero bg-base-200 ${tall}`;
  },
  render: ({ id, values, context }) => {
    const layout = values.variant;
    // Its image is the page's first picture when it is the page's first section (3.15, SEO-4).
    const first = id === context.firstSection;
    const aligned =
      values.alignment === "centre" || layout === "centred" ? "text-center" : "text-left";
    const width = contentWidthClass(values.contentWidth);
    const heroWidth = HERO_CONTENT_WIDTH_CLASS[values.contentWidth];
    const placed = layout === "minimal" ? undefined : values.image;
    const picture = pictureToDraw(placed, context);
    const image = picture?.image ?? null;
    const alt = picture?.alt ?? "";
    // A button's text of spaces only is no text: no empty box drawn for it.
    const firstLabel = values.buttonLabel.trim() === "" ? "" : values.buttonLabel;
    const secondLabel = values.secondButtonLabel.trim() === "" ? "" : values.secondButtonLabel;
    // Over a Neutral overlay, the theme's stylesheet and the overlay's own classes colour them, and
    // a sign-up's, but where the theme works out the text. Over the page's, they're coloured as on
    // any see-through colour (#3026).
    const buttonPlace =
      layout === "background" && overlayOf(values).color === "neutral" ? "overlay" : "around";
    const firstButton = (
      <ButtonLink
        label={firstLabel}
        link={values.buttonLink}
        context={context}
        place={buttonPlace}
      />
    );
    // A second button, outlined, beside the first (HH-5), wrapping under it on a phone. A theme whose
    // main buttons are outlined already draws it as a text link (`wf-second-button`), so the two
    // never look alike; on the picture it takes the text's colour, which a brand colour can lack.
    const buttons =
      secondLabel === "" ? (
        firstButton
      ) : (
        <div
          className={
            aligned === "text-center"
              ? "flex flex-wrap justify-center gap-3"
              : "flex flex-wrap gap-3"
          }
        >
          {firstButton}
          <ButtonLink
            label={secondLabel}
            link={values.secondButtonLink}
            context={context}
            kind="outline"
            place={buttonPlace}
            className={
              layout === "background"
                ? `wf-second-button ${overlayLayer(values).button}`
                : "wf-second-button"
            }
          />
        </div>
      );
    const under =
      values.under === "signup" ? (
        <NewsletterForm
          id={id}
          values={{ ...values, buttonLabel: values.signUpLabel }}
          context={context}
          row
          buttonPlace={buttonPlace}
          // As wide as a Narrow Hero's text, at Wide too: an email box needs no more. Its boxes fill
          // their line, so only a button on a line of its own is centred.
          className={aligned === "text-center" ? "mx-auto max-w-xl justify-center" : "max-w-xl"}
        />
      ) : (
        <>
          {buttons}
          {/* With no button drawn, it's under the text, which has its own space below. */}
          <SmallLine
            text={values.buttonNote}
            className={
              drawsButton(firstLabel, values.buttonLink, context) ||
              drawsButton(secondLabel, values.secondButtonLink, context)
                ? "mt-4"
                : undefined
            }
          />
        </>
      );
    // Narrow, a reading width; Wide, as wide as the content width allows (#1631).
    const wide = values.textWidth === "wide" && layout !== "split";
    // Text only and centred, the box is centred in its row as its words are (#1648); behind the
    // text, the row's flex centres it when centred, and sets it at its start on the left (#1658).
    const copyWidth =
      layout === "centred"
        ? "mx-auto max-w-2xl"
        : layout === "minimal" && aligned === "text-center"
          ? "mx-auto max-w-xl"
          : "max-w-xl";
    // Wide and centred, the box is centred in its row too, which at Content width Full is wider
    // than it; on the left, it keeps the row's left edge, as the sections around it do.
    const wideWidth = aligned === "text-center" ? `mx-auto ${HERO_WIDE_TEXT}` : HERO_WIDE_TEXT;
    const copy = (
      <div className={wide ? wideWidth : copyWidth}>
        <SmallLine text={values.eyebrow} look="eyebrow" className="mb-3" />
        <SectionTitle size="page">{values.title}</SectionTitle>
        <SectionLead className="py-6">{values.text}</SectionLead>
        {under}
      </div>
    );
    const fit = heroImageFit(values);
    if (fit === "half") {
      const joined = id === context.joinedHeader?.section;
      // Centred, the text's box is centred in its half too, or on a phone in the whole width.
      const box = aligned === "text-center" ? "text-center *:mx-auto" : aligned;
      return (
        <>
          {image !== null && (
            <Picture
              image={image}
              alt={alt}
              sizes={halfSizes(values.height, pictureRatio(image))}
              eager={first}
              shaped
              pictureClassName="shrink-0"
              className={`aspect-4/3 w-full object-cover md:absolute md:right-0 md:aspect-auto md:w-1/2 ${joined ? HALF_UNDER_HEADER : HALF_HEIGHT}`}
            />
          )}
          <div
            className={`${PADDED_COLUMN_CLASS} flex grow flex-col justify-center ${sectionPadding(values.padding)}`}
          >
            {/* The left half of the content's width, so the text starts where other sections' does. */}
            <div className={`mx-auto w-full ${width} ${LONG_WORDS}`}>
              <div
                className={
                  image === null
                    ? box
                    : `${box} md:w-1/2 ${halfGapClasses(values.padding).join(" ")}`
                }
              >
                {copy}
              </div>
            </div>
          </div>
        </>
      );
    }
    if (layout === "background") {
      // Over its picture, the gradient, which the picture would cover (CT-12), then the overlay.
      const gradient = image === null ? "" : gradientLayerClasses(values);
      const overlay = overlayLayer(values);
      const inset = fit === "inset";
      // The text is set on the overlay, in its colour's own text colour.
      const drawn = (
        <>
          {image !== null && (
            <Picture
              image={image}
              alt={alt}
              sizes={inset ? INSET_SIZES : "100vw"}
              spansWindow={!inset}
              eager={first}
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
          {gradient === "" ? null : (
            <div aria-hidden="true" className={`absolute inset-0 ${gradient}`} />
          )}
          {/* As every Hero's was before HH-3, so a saved one's export is unchanged. */}
          {overlay.layer === "" ? null : <div className={`absolute inset-0 ${overlay.layer}`} />}
          {/*
            On the left, the row spans the Hero's content width, its box at the row's left edge
            (#1658): daisyUI's hero-content centres its box otherwise, whatever the alignment.
          */}
          <OverlayText
            colour={overlay.text}
            before={`hero-content relative ${heroWidth} ${aligned === "text-left" ? "w-full justify-start " : ""}`}
            after={`${aligned}${inset ? ` ${LONG_WORDS}` : ""}`}
          >
            {copy}
          </OverlayText>
        </>
      );
      if (!inset) return drawn;
      // A card with the page round it (#1588): it holds the section's padding, round its text.
      return (
        <div
          className={`${PADDED_COLUMN_CLASS} relative m-4 flex min-w-0 grow ${textPlaceClass(values.textPlace)} justify-center overflow-hidden rounded-box lg:m-6 ${overlay.ground} ${sectionPadding(values.padding)}`}
        >
          {drawn}
        </div>
      );
    }
    if (layout === "minimal") {
      // Taller than its content (HH-4), it's centred in the frame's row: full width, as before.
      const full = values.height === "fit" ? "" : "w-full ";
      return <div className={`mx-auto ${full}${width} ${aligned}`}>{copy}</div>;
    }
    const centred = layout === "centred";
    const widthPx = CONTENT_WIDTH_PX[values.contentWidth];
    const frame = drawnFrame(values.frame);
    const sizes = !centred
      ? // Its size in the row too, which this sets: `max-w-xl` caps it, nothing stretches it.
        imageSizes(() => BESIDE_PX, BESIDE_FROM_DESKTOP, undefined)
      : widthPx === undefined
        ? "100vw"
        : `(min-width: ${widthPx}px) ${widthPx}px, 100vw`;
    const shown = {
      alt,
      sizes,
      spansWindow: centred && widthPx === undefined,
      eager: first,
    };
    return (
      <div
        className={`hero-content ${heroWidth} ${centred ? "flex-col gap-10" : "flex-col gap-10 lg:flex-row-reverse"} ${aligned}`}
      >
        {centred ? copy : null}
        {image === null ? null : frame === undefined ? (
          <Picture
            {...shown}
            image={image}
            className={
              centred
                ? "h-auto w-full rounded-box shadow-lg"
                : "h-auto w-full max-w-xl rounded-box shadow-lg"
            }
          />
        ) : (
          <FramedPicture
            {...shown}
            frame={frame}
            image={image}
            // A browser window beside the text is as wide as an image without one.
            className={frame === "browser" && !centred ? "max-w-xl shadow-lg" : "shadow-lg"}
          />
        )}
        {centred ? null : copy}
      </div>
    );
  },
});

/** The Hero (2.6). */
export const heroComponents: Readonly<Record<string, ComponentDef>> = {
  Hero: hero,
};
