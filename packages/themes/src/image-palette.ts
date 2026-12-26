import type { Oklch, ThemeTokens } from "@webforge/model";
import { contrastRatio, type Lab, labDistance, rgbToOklch, toLab, toOklch } from "./colors.js";
import { AA_LARGE, AA_TEXT, drawnColor, nearestLightness, SURFACES } from "./contrast.js";

/** One of an image's main colours, and how much of the image it covers (0–1). */
export type ImageColour = { readonly color: Oklch; readonly share: number };

/** The rounds k-means takes; a downscaled image settles well within them. */
const ROUNDS = 12;

/**
 * An image's main colours (PG-2), from its pixels (RGBA, as a canvas gives them, ideally of a
 * downscaled copy): up to `count` colours, the commonest first. Clear pixels (a logo's background)
 * are left out. Computed here, on this computer: nothing is sent anywhere. k-means in OKLab, where
 * distance is how different colours look, started from colours spread across the image's, so the
 * same image always gives the same colours.
 */
export function imageColours(pixels: ArrayLike<number>, count = 6): ImageColour[] {
  const points: Lab[] = [];
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    if ((pixels[at + 3] ?? 0) < 128) continue;
    points.push(toLab(rgbToOklch(pixels[at] ?? 0, pixels[at + 1] ?? 0, pixels[at + 2] ?? 0)));
  }
  if (points.length === 0) return [];
  // The start: the first point, then each time the point furthest from those chosen.
  const centres: Lab[] = [points[0] as Lab];
  while (centres.length < count) {
    let furthest: Lab | undefined;
    let best = 0;
    for (const point of points) {
      const near = Math.min(...centres.map((centre) => labDistance(point, centre)));
      if (near > best) {
        best = near;
        furthest = point;
      }
    }
    if (furthest === undefined) break;
    centres.push(furthest);
  }
  let members: number[] = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    members = points.map((point) => {
      let nearest = 0;
      centres.forEach((centre, index) => {
        if (labDistance(point, centre) < labDistance(point, centres[nearest] as Lab))
          nearest = index;
      });
      return nearest;
    });
    centres.forEach((_, index) => {
      const mine = points.filter((_point, at) => members[at] === index);
      if (mine.length === 0) return;
      const mean = (pick: (lab: Lab) => number) =>
        mine.reduce((sum, lab) => sum + pick(lab), 0) / mine.length;
      centres[index] = {
        l: mean((lab) => lab.l),
        a: mean((lab) => lab.a),
        b: mean((lab) => lab.b),
      };
    });
  }
  return centres
    .map((centre, index) => ({
      color: toOklch(centre),
      share: members.filter((member) => member === index).length / points.length,
    }))
    .filter((colour) => colour.share > 0)
    .sort((a, b) => b.share - a.share);
}

/** The brand colours a palette from an image proposes, each with its text colour. */
export type BrandProposal = Readonly<
  Record<
    "primary" | "primary-content" | "secondary" | "secondary-content" | "accent" | "accent-content",
    Oklch
  >
>;

/** Chroma below which a colour reads as grey: not a brand colour on its own. */
const GREY = 0.04;

/** How far apart two hues must be (degrees) to count as different colours. */
const HUE_APART = 30;

const hueGap = (a: number, b: number) => {
  const gap = Math.abs(a - b) % 360;
  return Math.min(gap, 360 - gap);
};

/** A palette's colours: the page's, or reversed sections'. */
type Palette = ThemeTokens["colors"];

/** Whether `foreground` reads on `background`, as they are stored and as a screen draws them. */
const readsOn = (foreground: Oklch, background: Oklch, needed: number) =>
  contrastRatio(foreground, background) >= needed &&
  contrastRatio(drawnColor(foreground), drawnColor(background)) >= needed;

/**
 * `color` as a brand colour of `palette`, with its text, the light or the dark of two in its own
 * hue: as it is when it reads, or at the nearest lightness, darker or lighter, that does. Its hue
 * and chroma are kept.
 *
 * It reads when it has `needed` contrast on the surfaces (the main colour is text on them, outline
 * buttons' labels; the accents are large text) and its text has 4.5:1 on it, both at once: moved
 * for one and then for the other, a colour stops reading on the surfaces (#2893). Tried in order:
 *
 * 1. all three surfaces and the text, which some lightness always meets on a built-in theme;
 * 2. Surface and the text, for surfaces a person chose too far apart for any colour to suit all;
 * 3. the text, and Surface as large text needs it, for a mid-grey Surface that a vivid colour can't
 *    be read on as small text: never the text alone, which can leave a button the page's own colour.
 *
 * When none of them can be met, as with a colour more vivid than a screen shows, it is black or
 * white, whichever is further from Surface: one of the two always has 4.5:1 on it.
 *
 * After the first, the theme's contrast check warns, and nothing is blocked (#312).
 */
function asBrand(color: Oklch, palette: Palette, needed: number): readonly [Oklch, Oklch] {
  const light: Oklch = { l: 0.98, c: Math.min(0.02, color.c), h: color.h };
  const dark: Oklch = { l: 0.22, c: Math.min(0.04, color.c), h: color.h };
  const tries = [
    [SURFACES, needed],
    [["base-100"], needed],
    [["base-100"], AA_LARGE],
  ] as const;
  for (const [surfaces, ratio] of tries) {
    const withText = (shade: Oklch): readonly [Oklch, Oklch] | undefined => {
      if (!surfaces.every((surface) => readsOn(shade, palette[surface], ratio))) return undefined;
      const text = [light, dark].find((each) => readsOn(each, shade, AA_TEXT));
      return text === undefined ? undefined : [shade, text];
    };
    const brand = withText(color) ?? nearestLightness(color, withText);
    if (brand !== undefined) return brand;
  }
  const ends = [
    [{ l: 0, c: 0, h: color.h }, light],
    [{ l: 1, c: 0, h: color.h }, dark],
  ] as const;
  const onSurface = ([end]: (typeof ends)[number]) => contrastRatio(end, palette["base-100"]);
  return onSurface(ends[0]) >= onSurface(ends[1]) ? ends[0] : ends[1];
}

/**
 * The brand colours an image's main `colours` propose for `theme` (PG-2, F-DS-7): Brand is the
 * commonest colourful one, weighted by how colourful it is; Accent and Second accent the next whose
 * hues differ, or Brand's hue turned for an image with fewer colours (a one-colour logo). Each is
 * then made readable as the contrast guideline asks (WCAG AA, as 2.1 checks the theme), with a text
 * colour of its own. Undefined for an image with no colours (all clear).
 */
export function brandFromImage(
  colours: readonly ImageColour[],
  theme: ThemeTokens,
): BrandProposal | undefined {
  if (colours.length === 0) return undefined;
  const colourful = colours
    .filter((colour) => colour.color.c >= GREY)
    .sort((a, b) => b.share * b.color.c - a.share * a.color.c);
  // A grey or black logo: its darkest colour, as the brand.
  const brand =
    colourful[0]?.color ??
    [...colours].sort((a, b) => a.color.l - b.color.l)[0]?.color ??
    (colours[0] as ImageColour).color;
  const chosen = [brand];
  for (const colour of colourful) {
    if (chosen.length === 3) break;
    if (chosen.every((each) => hueGap(each.h, colour.color.h) >= HUE_APART)) {
      chosen.push(colour.color);
    }
  }
  // Fewer colours than three: Brand's hue turned, a third of the wheel each way.
  const turns = [120, 240];
  while (chosen.length < 3) {
    const turn = turns[chosen.length - 1] ?? 180;
    chosen.push({ l: brand.l, c: Math.max(brand.c, GREY * 2), h: (brand.h + turn) % 360 });
  }
  return fitted([chosen[0], chosen[1], chosen[2]] as const, theme.colors);
}

/** Brand, Accent and Second accent `colours`, each fitted to `palette` with its text (asBrand). */
function fitted(
  colours: readonly [Oklch | undefined, Oklch | undefined, Oklch | undefined],
  palette: Palette,
): BrandProposal {
  const [primary, primaryText] = asBrand(colours[0] as Oklch, palette, AA_TEXT);
  const [secondary, secondaryText] = asBrand(colours[1] as Oklch, palette, AA_LARGE);
  const [accent, accentText] = asBrand(colours[2] as Oklch, palette, AA_LARGE);
  return {
    primary,
    "primary-content": primaryText,
    secondary,
    "secondary-content": secondaryText,
    accent,
    "accent-content": accentText,
  };
}

/**
 * The brand colours of reversed sections for a `proposal` on `theme` (#462 review): each in the
 * proposal's hue and chroma at the lightness reversed sections have it (#200), then fitted to the
 * reversed surfaces with its text, as the page's are. Undefined for a theme without reversed colours
 * of its own, which shows its page colours there.
 */
export function reversedBrand(
  proposal: BrandProposal,
  theme: ThemeTokens,
): BrandProposal | undefined {
  const reversed = theme.inverse;
  if (reversed === undefined) return undefined;
  const at = (role: "primary" | "secondary" | "accent"): Oklch => ({
    l: reversed[role].l,
    c: proposal[role].c,
    h: proposal[role].h,
  });
  return fitted([at("primary"), at("secondary"), at("accent")], reversed);
}

/**
 * `theme` with the brand colours `proposal` gives (PG-2, F-DS-7): Brand, Accent and Second accent,
 * each with its text, on the page; on reversed sections, each in its own hue and chroma at their
 * lightness ({@link reversedBrand}), for a theme with reversed colours of its own. A new theme:
 * `theme` is left as it is. Theme Studio's palette from an image and the quick start's colours
 * (3.11b) both use it.
 */
export function brandedTheme(theme: ThemeTokens, proposal: BrandProposal): ThemeTokens {
  // Copied by hand, colour by colour: `theme` may be an undo step's draft, which can't be cloned.
  const copied = (colors: ThemeTokens["colors"]) =>
    Object.fromEntries(
      Object.entries(colors).map(([role, color]) => [role, { ...color }]),
    ) as ThemeTokens["colors"];
  const colors = { ...copied(theme.colors), ...proposal };
  const reversed = reversedBrand(proposal, theme);
  const inverse =
    theme.inverse === undefined ? undefined : { ...copied(theme.inverse), ...(reversed ?? {}) };
  return { ...theme, colors, ...(inverse === undefined ? {} : { inverse }) };
}
