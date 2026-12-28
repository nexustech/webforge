import { type Breakpoint, type Responsive, resolveResponsive } from "@webforge/model";
import { createContext } from "react";
import { responsiveClasses } from "../responsive-value-classes.js";

/** The fewest and the most columns a Columns element has (2.17's toolbar adds and removes them). */
export const MIN_COLUMNS = 1;
export const MAX_COLUMNS = 4;

/**
 * How a Columns element shares its width, per device: equally, one column twice as wide as the
 * others (the first, the last or, with three, the middle one), or one under another.
 */
export const COLUMN_LAYOUTS = ["equal", "wideFirst", "wideLast", "wideMiddle", "stacked"] as const;
export type ColumnLayout = (typeof COLUMN_LAYOUTS)[number];

/**
 * The layouts that mean something with `count` columns, for 2.17's presets: ½·½, ⅔·⅓ and ⅓·⅔ with
 * two; ⅓·⅓·⅓, ½·¼·¼, ¼·½·¼ and ¼·¼·½ with three; equal with one or four. Stacked always applies.
 * Any other layout draws as equal.
 */
export function columnLayoutsFor(count: number): readonly ColumnLayout[] {
  if (count === 2) return ["equal", "wideFirst", "wideLast", "stacked"];
  if (count === 3) return ["equal", "wideFirst", "wideMiddle", "wideLast", "stacked"];
  return ["equal", "stacked"];
}

/**
 * Each layout's classes on the grid that holds the columns, written out in full. Columns sit side
 * by side in equal tracks; a wide column spans two. Each layout sets every span, so one set for a
 * device replaces another's: the first column is wide only with two or three columns, the last
 * likewise, the middle one only with three. Stacked puts them one under another.
 */
export const COLUMN_LAYOUT_CLASS: Readonly<Record<ColumnLayout, string>> = {
  equal:
    "grid-flow-col auto-cols-fr [&>*:first-child:nth-last-child(-n+3)]:col-span-1 [&>*:last-child:nth-child(-n+3)]:col-span-1 [&>*:nth-child(2):nth-last-child(2)]:col-span-1",
  wideFirst:
    "grid-flow-col auto-cols-fr [&>*:first-child:nth-last-child(-n+3)]:col-span-2 [&>*:last-child:nth-child(-n+3)]:col-span-1 [&>*:nth-child(2):nth-last-child(2)]:col-span-1",
  wideLast:
    "grid-flow-col auto-cols-fr [&>*:first-child:nth-last-child(-n+3)]:col-span-1 [&>*:last-child:nth-child(-n+3)]:col-span-2 [&>*:nth-child(2):nth-last-child(2)]:col-span-1",
  wideMiddle:
    "grid-flow-col auto-cols-fr [&>*:first-child:nth-last-child(-n+3)]:col-span-1 [&>*:last-child:nth-child(-n+3)]:col-span-1 [&>*:nth-child(2):nth-last-child(2)]:col-span-2",
  stacked:
    "grid-flow-row [&>*:first-child:nth-last-child(-n+3)]:col-span-1 [&>*:last-child:nth-child(-n+3)]:col-span-1 [&>*:nth-child(2):nth-last-child(2)]:col-span-1",
};

/** Two equal columns from a tablet up, one above the other on a phone: `md:grid-cols-2`. */
export const BESIDE_FROM_TABLET = {
  $responsive: { desktop: "equal", tablet: "equal", mobile: "stacked" },
} as const;

/** Where a Columns element's columns sit when one is taller than another (CP-14, #1544). */
export const COLUMN_LINE_UPS = ["top", "middle", "bottom"] as const;
type ColumnLineUp = (typeof COLUMN_LINE_UPS)[number];

/**
 * Each line-up's class on the grid. A column has no box of its own, only what it holds, so the
 * grid's items are aligned rather than stretched: on the canvas they are Puck's wrappers, which
 * hold each column tightly, so the canvas lines them up as the site does. Top adds nothing, as a
 * grid's columns already start at the top: a Columns saved before there was a setting keeps its
 * classes.
 */
export const COLUMN_LINE_UP_CLASS: Readonly<Record<ColumnLineUp, string>> = {
  top: "",
  middle: "items-center",
  bottom: "items-end",
};

/**
 * Two or three columns drawn last first, by `order` on the grid's children (on the canvas, Puck's
 * wrappers): the first drawn third, the second second, the last first. With four columns none of
 * these match, and they're drawn in their order. A screen reader and Tab still go through them
 * in their order: a page has one order of its HTML for every device.
 */
const LAST_FIRST_CLASS =
  "[&>*:first-child:nth-last-child(-n+3)]:order-3 [&>*:nth-child(2):nth-last-child(2)]:order-2 [&>*:last-child:nth-child(-n+3)]:order-1";
/** The same children in their order again, on a device after one that reverses them. */
const IN_ORDER_CLASS =
  "[&>*:first-child:nth-last-child(-n+3)]:order-none [&>*:nth-child(2):nth-last-child(2)]:order-none [&>*:last-child:nth-child(-n+3)]:order-none";

/**
 * The layout drawn with the columns last first: a wide first or last column swaps ends, so the
 * wide column is still the one drawn first with *First one wider* (product owner, 27 Nov 2026),
 * and drawn last with *Last one wider*. A wide middle column stays in the middle.
 */
function drawnLayout(layout: ColumnLayout, lastFirst: boolean): ColumnLayout {
  if (!lastFirst) return layout;
  if (layout === "wideFirst") return "wideLast";
  if (layout === "wideLast") return "wideFirst";
  return layout;
}

const BREAKPOINTS: readonly Breakpoint[] = ["mobile", "tablet", "desktop"];

/**
 * The classes on a Columns element's grid for its widths, `layout`, and *Last column first*,
 * `lastFirst`, on each device. Where no device draws them last first, `layout`'s classes alone,
 * exactly as before there was the setting.
 */
export function columnGridClasses(
  layout: Responsive<ColumnLayout>,
  lastFirst: Responsive<boolean> | undefined,
): string {
  const reversed = (breakpoint: Breakpoint) =>
    lastFirst !== undefined && resolveResponsive(lastFirst, breakpoint) === true;
  // A layout that isn't one of them (a file edited by hand, say) draws as Equal.
  const classesOf = (value: ColumnLayout) =>
    COLUMN_LAYOUT_CLASS[value] ?? COLUMN_LAYOUT_CLASS.equal;
  if (!BREAKPOINTS.some(reversed)) {
    return responsiveClasses(layout, classesOf);
  }
  const each = (breakpoint: Breakpoint) => {
    const drawn = drawnLayout(resolveResponsive(layout, breakpoint), reversed(breakpoint));
    return `${classesOf(drawn)} ${reversed(breakpoint) ? LAST_FIRST_CLASS : IN_ORDER_CLASS}`;
  };
  return responsiveClasses<string>(
    { $responsive: { mobile: each("mobile"), tablet: each("tablet"), desktop: each("desktop") } },
    (classes) => classes,
  );
}

/**
 * The widest a column can be, as a share of its Columns, with a layout: a wide column takes ⅔ of
 * two, an equal one half. Columns don't know how many they hold on the canvas, so this assumes two
 * or more: an image in a column asks for a file this wide at most.
 */
const WIDEST_COLUMN: Readonly<Record<ColumnLayout, number>> = {
  equal: 1 / 2,
  wideFirst: 2 / 3,
  wideLast: 2 / 3,
  wideMiddle: 1 / 2,
  stacked: 1,
};

/** The layout of the Columns an element is in, per device; null outside Columns. */
export const ColumnsLayoutContext = createContext<Responsive<ColumnLayout> | null>(null);

/**
 * How an image is cut to fill its frame on a device (3.19): to a shape, its width ÷ its height;
 * to a set height, in pixels; or, as its own shape, not at all.
 */
export type ImageFrame = { readonly ratio: number } | { readonly height: number } | null;

/** The most of its Columns an image's column takes on a device: all of it outside Columns. */
const columnShare = (layout: Responsive<ColumnLayout> | null, breakpoint: Breakpoint): number =>
  layout === null ? 1 : WIDEST_COLUMN[resolveResponsive(layout, breakpoint)];

/**
 * Whether an image at most `maxPx` wide on Desktop (none: as wide as it can be), in Columns laid out as `layout` or in none and in a section
 * `sectionPx` wide, shows across the window on Desktop, so it comes in the widest file too
 * (`Picture`'s `spansWindow`, #2812): nothing caps it, as {@link imageSizes} works it out.
 */
export const spansWindow = (
  maxPx: number | undefined,
  layout: Responsive<ColumnLayout> | null,
  sectionPx: number | undefined,
): boolean =>
  sectionPx === undefined && maxPx === undefined && columnShare(layout, "desktop") === 1;

/** `across`, `wider` times as wide: rounded up once it is, so a file is never narrower than shown. */
export function widen(across: number, wider: number): number {
  return wider === 1 ? Math.round(across) : Math.ceil(across * wider);
}

/**
 * The `sizes` of an image at most `maxPx` wide (none: as wide as it can be), in Columns laid out
 * as `layout` or in none, in a section whose content is at most `sectionPx` wide (none: Full, or
 * outside a section, 3.21): the widest it can show on Desktop (from 1024 px), on Tablet (from
 * 768 px) and on Mobile, so the browser fetches no larger a file than it shows (X2).
 *
 * Cut to a `frame`, a picture wider in proportion than the frame (`ratio`, its width ÷ its height)
 * shows wider than the frame, to cover its height, so it asks for that width: a 16:9 picture in a
 * 448 px wide 3:4 frame, 597 px high, shows 1062 px wide (rounded up). Under a set height it shows at least as
 * wide as that height × its proportions.
 */
export function imageSizes(
  maxPx: (breakpoint: Breakpoint) => number | undefined,
  layout: Responsive<ColumnLayout> | null,
  sectionPx: number | undefined,
  frame: (breakpoint: Breakpoint) => ImageFrame = () => null,
  ratio = 1,
): string {
  const share = (breakpoint: Breakpoint) => columnShare(layout, breakpoint);
  /** How much wider than its frame the picture shows, cut to a shape. */
  const scale = (cut: ImageFrame) =>
    cut !== null && "ratio" in cut ? Math.max(1, ratio / cut.ratio) : 1;
  /** How wide a set height shows the picture at least. */
  const coverPx = (cut: { readonly height: number }) => Math.ceil(cut.height * ratio);
  const shown = (breakpoint: Breakpoint) => {
    const cap = maxPx(breakpoint);
    const cut = frame(breakpoint);
    const wider = scale(cut);
    const fluid = `${widen(share(breakpoint) * 100, wider)}vw`;
    const across = cap === undefined ? fluid : `min(${widen(cap, wider)}px, ${fluid})`;
    return cut !== null && "height" in cut ? `max(${across}, ${coverPx(cut)}px)` : across;
  };
  // In a Full section, or outside one, as wide as the screen lets it be, as on Tablet and Mobile.
  if (sectionPx === undefined) {
    return `(min-width: 1024px) ${shown("desktop")}, (min-width: 768px) ${shown("tablet")}, ${shown("mobile")}`;
  }
  const desktopMax = maxPx("desktop");
  const desktopCap = Math.round(sectionPx * share("desktop"));
  const desktopCut = frame("desktop");
  const desktopFrame = desktopMax === undefined ? desktopCap : Math.min(desktopMax, desktopCap);
  const desktopWide = widen(desktopFrame, scale(desktopCut));
  const desktop =
    desktopCut !== null && "height" in desktopCut
      ? Math.max(desktopWide, coverPx(desktopCut))
      : desktopWide;
  return `(min-width: 1024px) ${desktop}px, (min-width: 768px) ${shown("tablet")}, ${shown("mobile")}`;
}
