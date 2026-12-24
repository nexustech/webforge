import { widen } from "./catalogue/column-layouts.js";

/**
 * Rows of cards, laid out as a grid lays them but with a last row that isn't full centred
 * (#1372): wrapping flex rows, each card the width of one column, so one or two Pricing plans
 * sit centred at a third of the width each, and a fourth feature under three is centred under
 * them. The width is on each direct child, which on the canvas is Puck's wrapper around the card.
 *
 * Each is a literal string, so Tailwind finds its classes in the source. A width is a column's
 * share of the row once the gaps between the columns are taken out, in the theme's spacing unit
 * as the gap is (`gap-6` is `var(--spacing) * 6`): a theme's Spacing changes that unit, and a
 * width in rem would leave too little room for the last column, so three would wrap to two.
 *
 * Heights (#1511): the browser stretches each direct child to its row's height, so cards in a row
 * are the same height. On the canvas Puck's wrapper is the one stretched, and the canvas's own
 * styles make the card fill it (the engine's `WRAPPING_ROW_ELEMENT`). Not `h-full` on the card: on
 * the site that stops Chromium stretching it. `items-start` on a row draws each card at its own
 * height (Features' *Fit the text*).
 */
export const CARD_ROWS = {
  /** Three across from `md`, a `gap-6`. */
  threeGap6:
    "flex flex-wrap justify-center gap-6 *:w-full md:*:w-[calc((100%-var(--spacing)*12)/3)]",
  /**
   * Three across from `md`, a `gap-6`, every card as tall as the tallest on any row (#1511): from
   * `md` a grid of six columns, each card spanning two, its rows `1fr`, so all of them take the
   * tallest row's height. A last row that isn't full is centred as the flex rows centre it, by
   * counting the cards: one alone starts at the third column, the first of two at the second.
   * Below `md`, one card across, each as tall as its own text. It keeps `flex-wrap`, which the
   * canvas reads to take drops on either side of a card.
   */
  threeGap6EveryRow:
    "flex flex-wrap justify-center gap-6 *:w-full md:grid md:auto-rows-fr md:grid-cols-6 md:*:col-span-2 md:[&>:last-child:nth-child(3n+1)]:col-start-3 md:[&>:nth-last-child(2):nth-child(3n+1)]:col-start-2",
  /** Three across from `md`, a `gap-10`. */
  threeGap10:
    "flex flex-wrap justify-center gap-10 *:w-full md:*:w-[calc((100%-var(--spacing)*20)/3)]",
  /** Two across from `md`, a `gap-8`. */
  twoGap8: "flex flex-wrap justify-center gap-8 *:w-full md:*:w-[calc((100%-var(--spacing)*8)/2)]",
  /** Two across from `md`, a `gap-10`. */
  twoGap10:
    "flex flex-wrap justify-center gap-10 *:w-full md:*:w-[calc((100%-var(--spacing)*10)/2)]",
  /** Two across from `sm`, three from `md`, a `gap-6`. */
  twoThreeGap6:
    "flex flex-wrap justify-center gap-6 *:w-full sm:*:w-[calc((100%-var(--spacing)*6)/2)] md:*:w-[calc((100%-var(--spacing)*12)/3)]",
  /** Two across from `sm`, three from `md`, a `gap-8`. */
  twoThreeGap8:
    "flex flex-wrap justify-center gap-8 *:w-full sm:*:w-[calc((100%-var(--spacing)*8)/2)] md:*:w-[calc((100%-var(--spacing)*16)/3)]",
  /** Two across from `sm`, four from `md`, a `gap-10`. */
  twoFourGap10:
    "flex flex-wrap justify-center gap-10 *:w-full sm:*:w-[calc((100%-var(--spacing)*10)/2)] md:*:w-[calc((100%-var(--spacing)*30)/4)]",
  /** Two across from `sm`, three from `lg`, a `gap-8`. */
  twoThreeLgGap8:
    "flex flex-wrap justify-center gap-8 *:w-full sm:*:w-[calc((100%-var(--spacing)*8)/2)] lg:*:w-[calc((100%-var(--spacing)*16)/3)]",
} as const;

/**
 * How wide the picture across the top of a card shows, for its `sizes`, in one of the rows above
 * that go two then three across: three from `threeFrom` px, in a section `sectionPx` wide or, with
 * none, as wide as the page (#2558, #2638). A picture wider in proportion (`ratio`, its width ÷ its
 * height) than the `shape` it's cut to shows wider than the card, to cover its height, so it asks
 * for that width.
 */
export function cardPictureSizes({
  threeFrom,
  sectionPx,
  shape,
  ratio,
}: {
  readonly threeFrom: 768 | 1024;
  readonly sectionPx: number | undefined;
  readonly shape: number;
  readonly ratio: number;
}): string {
  const wider = Math.max(1, ratio / shape);
  const fluid = `${widen(33, wider)}vw`;
  // Below the section's own width, a third of the window is less than a third of the section.
  const third = sectionPx === undefined ? fluid : `min(${widen(sectionPx / 3, wider)}px, ${fluid})`;
  return `(min-width: ${threeFrom}px) ${third}, (min-width: 640px) ${widen(50, wider)}vw, ${widen(100, wider)}vw`;
}
