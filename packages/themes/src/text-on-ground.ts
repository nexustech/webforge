import { type Oklch, parseTextOn, type ThemeTokens } from "@webforge/model";
import {
  AA_TEXT,
  drawnColor,
  oklchToSrgb,
  resolveColorRef,
  rgbToOklch,
  shownColors,
} from "./colors.js";
import { laidOver } from "./contrast.js";
import { contrastOn, type Surface } from "./surface.js";

const BLACK: Oklch = { l: 0, c: 0, h: 0 };
const WHITE: Oklch = { l: 1, c: 0, h: 0 };

/**
 * `color` at `opacity` (0–1) over `under`, as a screen draws it: in whole steps of red, green and
 * blue, so rounding can't take a text that reads under the line.
 */
function drawnOver(color: Oklch, opacity: number, under: Oklch): Oklch {
  const { r, g, b } = laidOver(oklchToSrgb(color), opacity, oklchToSrgb(under));
  const channel = (value: number) => Math.round(value * 255);
  return rgbToOklch(channel(r), channel(g), channel(b));
}

/**
 * The colour of text on `grounds`, colour refs, in the page's colours or a Reversed section's
 * (#2974): one the theme has no text colour for, or a gradient's two ends, where the harder one
 * counts. The theme's Text or Surface colour, whichever reads better; where that isn't enough for
 * AA, black or white. One of those reads on any one colour; on a gradient nothing reads on, it's the
 * theme's. A see-through one is read over the page's colour: a name doesn't say what else may be
 * behind it. The one place the text's colour is worked out in. Undefined when the theme lacks one
 * of `grounds`.
 */
export function textOnGround(
  theme: ThemeTokens,
  grounds: readonly string[],
  palette: Surface["palette"],
): Oklch | undefined {
  const colors = shownColors(theme, palette);
  const behind = grounds.flatMap((ref) => {
    const ground = resolveColorRef(theme, ref, "ground", palette);
    return ground === undefined
      ? []
      : [drawnOver(ground.color, ground.opacity, colors["base-100"])];
  });
  const [background, end] = behind;
  if (background === undefined || behind.length !== grounds.length) return undefined;
  const surface: Surface = {
    palette,
    background,
    ...(end === undefined ? {} : { gradient: [background, end] }),
  };
  const ratio = (color: Oklch) => contrastOn(surface, drawnColor(color));
  const better = (one: Oklch, other: Oklch) => (ratio(other) > ratio(one) ? other : one);
  const own = better(colors["base-content"], colors["base-100"]);
  if (ratio(own) >= AA_TEXT) return own;
  const plain = better(BLACK, WHITE);
  return ratio(plain) >= AA_TEXT ? plain : own;
}

/**
 * What `text` shows, as {@link resolveColorRef} does for a mark: a colour ref, or the name of the
 * text's colour on a Background (`textOnName`).
 */
export function resolveTextColour(
  theme: ThemeTokens,
  text: string,
  palette: Surface["palette"],
): ReturnType<typeof resolveColorRef> {
  const grounds = parseTextOn(text);
  if (grounds === undefined) return resolveColorRef(theme, text, "mark", palette);
  const color = textOnGround(theme, grounds, palette);
  return color === undefined ? undefined : { color, opacity: 1 };
}
