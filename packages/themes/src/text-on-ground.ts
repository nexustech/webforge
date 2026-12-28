import {
  type Ground,
  isFaint,
  type Oklch,
  parseColorRef,
  parseTextOn,
  type TextOn,
  type ThemeTokens,
} from "@webforge/model";
import { AA_TEXT, drawnColor, resolveColorRef, shownColors } from "./colors.js";
import { contrastOn, type SeenBehind, seenBehind } from "./ground-colours.js";

const BLACK: Oklch = { l: 0, c: 0, h: 0 };
const WHITE: Oklch = { l: 1, c: 0, h: 0 };

/** The contrast of a colour on what's seen of `ground`, both as a screen draws them. */
function readingOn(theme: ThemeTokens, ground: Ground, palette: SeenBehind["palette"]) {
  const seen = seenBehind(theme, ground, palette)?.colours.map(drawnColor);
  if (seen === undefined) return undefined;
  return (color: Oklch) => contrastOn({ colours: seen }, drawnColor(color));
}

/** The text on `ground` if it can be read there: its `from`, or the text of what's behind it. */
function textBefore(
  theme: ThemeTokens,
  { from, behind }: Ground,
  palette: SeenBehind["palette"],
): Oklch | undefined {
  if (from !== undefined) return resolveColorRef(theme, from, "mark", palette)?.color;
  return typeof behind === "object" ? textOnGround(theme, behind, palette) : undefined;
}

/**
 * The colour of text on `ground`, in the page's colours or a Reversed section's (#2974, #3017): one
 * the theme pairs no text with, or a see-through one, as it's seen over what's behind it. The first
 * that can be read (AA) of the text it has otherwise (`from`, or the text of what's behind it); the
 * theme's Text or Surface colour, whichever reads better; black or white. One of those reads on any
 * one colour; on a gradient nothing reads on, it's the theme's, or its own where that's no worse. The
 * one place the text's colour is worked out in. Undefined where what's seen there can't be known.
 */
export function textOnGround(
  theme: ThemeTokens,
  ground: Ground,
  palette: SeenBehind["palette"],
): Oklch | undefined {
  const ratio = readingOn(theme, ground, palette);
  if (ratio === undefined) return undefined;
  const better = (one: Oklch, other: Oklch) => (ratio(other) > ratio(one) ? other : one);
  const colors = shownColors(theme, palette);
  const kept = textBefore(theme, ground, palette);
  if (kept !== undefined && ratio(kept) >= AA_TEXT) return kept;
  const own = better(colors["base-content"], colors["base-100"]);
  if (ratio(own) >= AA_TEXT) return own;
  const plain = better(BLACK, WHITE);
  if (ratio(plain) >= AA_TEXT) return plain;
  return kept === undefined ? own : better(kept, own);
}

/** The colour the theme pairs with a text's: `base-100` for its Text, `primary` for Brand's text. */
const pairOf = (role: string) =>
  role === "base-content" ? "base-100" : role.replace(/-content$/, "");

/**
 * What reads on a fill in the colour of the text on `ground` (a hovered outlined button's label): the
 * colour the theme pairs with that text where it's the one the text has anyway, else what's seen of
 * the ground, which the text was chosen to be read on.
 */
export function labelOnGround(
  theme: ThemeTokens,
  ground: Ground,
  palette: SeenBehind["palette"],
): Oklch | undefined {
  const text = textOnGround(theme, ground, palette);
  const [seen] = seenBehind(theme, ground, palette)?.colours ?? [];
  if (text === undefined || seen === undefined) return undefined;
  const { from } = ground;
  const colourOf = (ref: string) => resolveColorRef(theme, ref, "mark", palette)?.color;
  const kept = from !== undefined && isSameColour(colourOf(from), text);
  return (kept ? colourOf(pairOf(from)) : undefined) ?? seen;
}

const isSameColour = (one: Oklch | undefined, other: Oklch) =>
  one?.l === other.l && one.c === other.c && one.h === other.h;

/**
 * The text called `name` (`textOnName`) where the theme gives it the colour it has anyway: the role,
 * or `around` for the colour of the text around it, on a colour too faint to choose one. `undefined`
 * where it gives another, or `name` is of a solid colour, which has none.
 */
export function textItHas(
  theme: ThemeTokens,
  name: string,
  palette: SeenBehind["palette"],
  even: boolean,
): string | undefined {
  const named = parseTextOn(name);
  if (named?.behind === undefined) return undefined;
  const ground = even ? inEvenSection(named) : named;
  const text = textOnGround(theme, ground, palette);
  if (text === undefined || !isSameColour(textBefore(theme, ground, palette), text))
    return undefined;
  const { from, on } = ground;
  const colour = parseColorRef(on);
  return from === undefined || (colour !== undefined && isFaint(colour)) ? "around" : from;
}

/** `ground` in an even section of a page, which the theme may stripe. */
export function inEvenSection(ground: Ground): Ground {
  const { behind, surface } = ground;
  return {
    ...ground,
    ...(surface === "section" ? { surface: "stripe" as const } : {}),
    ...(typeof behind === "object" ? { behind: inEvenSection(behind) } : {}),
  };
}

/**
 * What the text of `there` shows, as {@link resolveColorRef} does for a mark: a colour ref, or the
 * name of the text's colour on a Background (`textOnName`). A name doesn't say whether its section is
 * striped, so it's worked out on the ground that's given with it.
 */
export function resolveTextColour(
  theme: ThemeTokens,
  { text, ...ground }: Ground & Pick<TextOn, "text">,
  palette: SeenBehind["palette"],
): ReturnType<typeof resolveColorRef> {
  const named = parseTextOn(text);
  if (named === undefined) return resolveColorRef(theme, text, "mark", palette);
  const color = textOnGround(theme, isStripedIn(ground) ? inEvenSection(named) : named, palette);
  return color === undefined ? undefined : { color, opacity: 1 };
}

/** Whether a stripe is seen in `ground`. */
const isStripedIn = ({ surface, behind }: Ground): boolean =>
  surface === "stripe" || (typeof behind === "object" && isStripedIn(behind));
