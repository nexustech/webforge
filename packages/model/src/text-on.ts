import { type ColorRef, formatColorRef, parseColorRef } from "./color-ref.js";

// The text's colour on a Background the theme has no text colour for (#2974): a shade, one of the
// person's own colours, another colour, or a gradient. It's worked out from the theme where the
// theme's CSS is written (`textOnGround` in `@webforge/themes`), so a component gives only its name.

/** What each name starts with. No theme colour does, so a name is never a colour ref too. */
const PREFIX = "on-";
/** Between a gradient's two ends: no colour ref has two dashes together. */
const BETWEEN = "--";

/** `colour` as a part of a name: its ref, in full strength, a hex without the brackets and hash. */
const partOf = ({ base, shade }: ColorRef): string =>
  "hex" in base
    ? base.hex.slice(1)
    : formatColorRef({ base, ...(shade === undefined ? {} : { shade }) });

/**
 * The name of the text's colour on `grounds`, colour refs: one, or a gradient's two ends.
 * `on-primary-300`, `on-own-sky`, `on-1f6feb`, `on-primary--accent`. For solid ones: an opacity is
 * left out, as what shows through would count too.
 */
export const textOnName = (grounds: readonly ColorRef[]): string =>
  `${PREFIX}${grounds.map(partOf).join(BETWEEN)}`;

/** The custom property the theme's CSS gives the colour called `name` in: `--wf-on-primary-300`. */
export const textOnVariable = (name: string): string => `--wf-${name}`;

/**
 * The colour refs a name of {@link textOnName}'s is for, or `undefined` for any other text: a person
 * can type one in the site's own stylesheet, so nothing but a colour gets through.
 */
export function parseTextOn(name: string): readonly string[] | undefined {
  if (!name.startsWith(PREFIX)) return undefined;
  const parts = name.slice(PREFIX.length).split(BETWEEN);
  if (parts.length > 2) return undefined;
  const refs = parts.map((part) => (/^[0-9a-f]{6}$/.test(part) ? `[#${part}]` : part));
  const colours = refs.flatMap((ref) => parseColorRef(ref) ?? []);
  // Written another way (an opacity, a hex in its brackets), it isn't the name the app gives.
  return colours.length === refs.length && textOnName(colours) === name ? refs : undefined;
}

/** The names of {@link textOnName}'s whose variables `texts` (classes, or CSS) use, once each, sorted. */
export function textOnNamesIn(texts: Iterable<string>): string[] {
  const names = new Set<string>();
  for (const text of texts) {
    for (const [, name = ""] of text.matchAll(/--wf-(on-[\w-]+)/g)) {
      if (parseTextOn(name) !== undefined) names.add(name);
    }
  }
  return [...names].sort();
}

/**
 * What's behind something: a colour, and what shows through it (#2979). Followed to the end, it's
 * every colour that is seen there, the nearest first.
 */
export type Ground = {
  /** Its colour ref: `primary`, `primary/50`, or the colour a gradient starts with. */
  readonly on: string;
  /** The colour a gradient ends with. */
  readonly to?: string;
  /**
   * What shows through it, where it isn't solid: another ground; `otherPalette`, the page in its own
   * colours, behind a section in the other ones; or a `picture`, whose colours can't be known.
   */
  readonly behind?: Ground | "otherPalette" | "picture";
  /**
   * Which of the page's surfaces the theme gives it, where only the theme's stylesheet knows: a
   * `card` in its card style, or the page's colour in an even section, which it may `stripe`; a
   * card in one is a `stripedCard`. For what measures it: what draws it needs no telling.
   */
  readonly surface?: "stripe" | "card" | "stripedCard";
};

/** The text around an item and what's behind it, at rest or hovered (#2979). */
export type TextOn = Ground & {
  /**
   * The text's colour as it's drawn, a chosen one included: a colour ref (`primary-content`), or the
   * name of one the theme's CSS works out (`on-primary-300`, `textOnName`).
   */
  readonly text: string;
  /** Whose the ground is: the section's frame's, its picture's overlay's, or a Background's. */
  readonly by: "frame" | "picture" | "background";
};
