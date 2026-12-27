import { type ColorRef, formatColorRef, parseColorRef } from "./color-ref.js";

// The text's colour on a Background the theme has no text colour for (#2974): a shade, one of the
// person's own colours, another colour, or a gradient. It's worked out from the theme where the
// theme's CSS is written (`textOnGround` in `@webforge/themes`), so a component gives only its name.

/** What each name starts with. No theme colour does, so a name is never a colour ref too. */
const PREFIX = "on-";
/** Between a gradient's two ends: no colour ref has two dashes together. */
const BETWEEN = "--";
/** Before a colour's opacity, where it has one: a class can't have a slash in a variable's name. */
const AT = "-at-";

/** `colour` as a part of a name: its ref, a hex without the brackets and hash, then its opacity. */
const partOf = ({ base, shade, opacity }: ColorRef): string => {
  const colour =
    "hex" in base
      ? base.hex.slice(1)
      : formatColorRef({ base, ...(shade === undefined ? {} : { shade }) });
  return opacity === undefined ? colour : `${colour}${AT}${opacity}`;
};

/** The colour ref {@link partOf} wrote as `part`; anything else comes back as no ref, or another. */
const refOf = (part: string): string => {
  const [colour = "", opacity] = part.split(AT);
  const ref = /^[0-9a-f]{6}$/.test(colour) ? `[#${colour}]` : colour;
  return opacity === undefined ? ref : `${ref}/${opacity}`;
};

/**
 * The name of the text's colour on `grounds`, colour refs: one, or a gradient's two ends.
 * `on-primary-300`, `on-own-sky`, `on-1f6feb-at-80`, `on-primary--accent`.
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
  const refs = parts.map(refOf);
  const colours = refs.flatMap((ref) => parseColorRef(ref) ?? []);
  // Written another way (a slash, a hex in its brackets), it isn't the name the app gives.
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
