import { type Oklch, parseColorRef, type ShadeStep, type ThemeTokens } from "@webforge/model";

/** Each shade's OKLCH lightness, lightest first, as Tailwind's own palettes run. */
const SHADE_LIGHTNESS: Readonly<Record<ShadeStep, number>> = {
  50: 0.97,
  100: 0.94,
  200: 0.88,
  300: 0.8,
  400: 0.71,
  500: 0.62,
  600: 0.53,
  700: 0.45,
  800: 0.38,
  900: 0.31,
  950: 0.23,
};

/** How much of the colour's chroma each shade keeps: less at the light and dark ends. */
const SHADE_CHROMA: Readonly<Record<ShadeStep, number>> = {
  50: 0.25,
  100: 0.4,
  200: 0.6,
  300: 0.8,
  400: 0.95,
  500: 1,
  600: 1,
  700: 0.95,
  800: 0.85,
  900: 0.75,
  950: 0.6,
};

/** `color`'s shade `step` (2.1): its hue, a fixed lightness, its chroma scaled for that lightness. */
export function shadeOf(color: Oklch, step: ShadeStep): Oklch {
  return { l: SHADE_LIGHTNESS[step], c: color.c * SHADE_CHROMA[step], h: color.h };
}

/** A colour as a screen shows it: gamma-encoded sRGB channels from 0 to 1. */
export type Srgb = { readonly r: number; readonly g: number; readonly b: number };

/** Linear sRGB channel `value` gamma-encoded, clipped to what a screen shows. */
const encode = (value: number) => {
  const clipped = Math.min(1, Math.max(0, value));
  return clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055;
};

/** Gamma-encoded sRGB channel `value` back to linear light. */
const decode = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

/** `color` in sRGB (through OKLab), clipped to what a screen shows: for swatches and contrast. */
export function oklchToSrgb({ l, c, h }: Oklch): Srgb {
  const radians = (h * Math.PI) / 180;
  const a = c * Math.cos(radians);
  const b = c * Math.sin(radians);
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: encode(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short),
    g: encode(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short),
    b: encode(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short),
  };
}

/** The relative luminance (WCAG 2) of a gamma-encoded sRGB colour. */
const luminance = ({ r, g, b }: Srgb) =>
  0.2126 * decode(r) + 0.7152 * decode(g) + 0.0722 * decode(b);

/** The WCAG 2 contrast ratio of two gamma-encoded sRGB colours, from 1 (none) to 21. */
export function srgbContrast(one: Srgb, other: Srgb): number {
  const [a, b] = [luminance(one), luminance(other)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** `top` laid over `under` at `opacity` (0–1), as a browser blends it. */
export const laidOver = (top: Srgb, opacity: number, under: Srgb): Srgb => ({
  r: top.r * opacity + under.r * (1 - opacity),
  g: top.g * opacity + under.g * (1 - opacity),
  b: top.b * opacity + under.b * (1 - opacity),
});

/**
 * The WCAG 2 contrast ratio of `foreground` on `background`, from 1 (none) to 21 (black on white).
 * A foreground at `opacity` (0–1) is first laid over the background, as a browser draws it.
 */
export function contrastRatio(foreground: Oklch, background: Oklch, opacity = 1): number {
  const under = oklchToSrgb(background);
  const front = luminance(laidOver(oklchToSrgb(foreground), opacity, under));
  const back = luminance(under);
  return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
}

/** WCAG AA: text, and large text or a coloured part (a heading, a button's edge) against its ground. */
export const AA_TEXT = 4.5;
export const AA_LARGE = 3;

/** The surfaces brand colours, and the person's own, are measured on. */
export const SURFACES = ["base-100", "base-200", "base-300"] as const;

/** A `#rrggbb` colour (sRGB, as an arbitrary class writes it) in OKLCH, through OKLab. */
export function hexToOklch(hex: string): Oklch {
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
  return rgbToOklch(channel(1), channel(3), channel(5));
}

/** An sRGB colour, each channel 0–255 (a pixel's), in OKLCH, through OKLab. */
export function rgbToOklch(red: number, green: number, blue: number): Oklch {
  const [r, g, b] = [red, green, blue].map((channel) => decode(channel / 255)) as [
    number,
    number,
    number,
  ];
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const medium = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const l = 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short;
  const a = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short;
  const bLab = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short;
  const h = (Math.atan2(bLab, a) * 180) / Math.PI;
  return { l, c: Math.hypot(a, bLab), h: h < 0 ? h + 360 : h };
}

/**
 * What colour ref `ref` (a colour style field's value, `@webforge/model`'s `parseColorRef`) shows
 * with `tokens`, drawn as a mark or a ground, in its page colours or those of inverse sections: the
 * colour, and its opacity from 0 to 1. A field's own hex colour is the same everywhere; one of the
 * person's colours (TC-1a) has a value of its own as a mark in inverse sections (#2946). Undefined for a ref that isn't one, or names one of
 * the person's colours the theme doesn't have.
 */
export function resolveColorRef(
  tokens: ThemeTokens,
  ref: string,
  as: DrawnAs,
  palette: "colors" | "inverse" = "colors",
): { readonly color: Oklch; readonly opacity: number } | undefined {
  const parsed = parseColorRef(ref);
  if (parsed === undefined) return undefined;
  const colors = shownColors(tokens, palette);
  // A shade has a lightness of its own, so its colour isn't fitted first: that takes a while.
  const drawnAs = parsed.shade === undefined ? as : "ground";
  const base =
    "role" in parsed.base
      ? colors[parsed.base.role]
      : "own" in parsed.base
        ? ownColorOf(tokens, parsed.base.own, drawnAs, palette)
        : hexToOklch(parsed.base.hex);
  // One of the person's colours the theme no longer has draws nothing.
  if (base === undefined) return undefined;
  return {
    color: parsed.shade === undefined ? base : shadeOf(base, parsed.shade),
    opacity: (parsed.opacity ?? 100) / 100,
  };
}

/** The surfaces one of the person's colours is fitted to in reversed sections, tried in order. */
const REVERSED_SURFACES = [SURFACES, ["base-100"]] as const;

/**
 * One of the person's colours (TC-1a, #1217) as a mark in sections that invert the page (2.4),
 * worked out from it: as it is where it stands apart by a coloured part's 3:1 (WCAG 1.4.11) from
 * all three of their surfaces, as {@link SURFACES} are checked, else its hue and chroma at the
 * nearest lightness that does (#2946). Where none does, as among surfaces a person chose, the same
 * for the first surface alone; and as it is when that has none either.
 */
function reversedOwnColor(tokens: ThemeTokens, color: Oklch): Oklch {
  const palette = inverseColors(tokens);
  for (const surfaces of REVERSED_SURFACES) {
    const reading = (shade: Oklch) =>
      surfaces.every((surface) => readsOn(shade, palette[surface], AA_LARGE)) ? shade : undefined;
    const fitted = reading(color) ?? nearestLightness(color, reading);
    if (fitted !== undefined) return fitted;
  }
  return color;
}

/**
 * What a colour is drawn as (#2946): a `mark` on a surface (text, an icon, a border), which has to
 * stand apart from it, or the `ground` under others (a background, a gradient's end), which
 * doesn't. Asked for wherever a colour ref is read, as one of the person's colours differs between
 * them in reversed sections.
 */
export type DrawnAs = "mark" | "ground";

/**
 * One of `tokens`' own colours by its id (TC-1a), in the page's colours or reversed sections', where
 * a mark is fitted to their surfaces ({@link reversedOwnColor}) and a ground is as chosen; none for
 * an id the theme doesn't have.
 */
export function ownColorOf(
  tokens: ThemeTokens,
  id: string,
  as: DrawnAs,
  palette: "colors" | "inverse" = "colors",
): Oklch | undefined {
  const own = tokens.ownColors?.find((each) => each.id === id);
  if (own === undefined) return undefined;
  return palette === "inverse" && as === "mark" ? reversedOwnColor(tokens, own.color) : own.color;
}

/**
 * The colours of sections that invert the page (2.4): the theme's own, or, for a theme without
 * them, its colours with `neutral` as the surface and `neutral-content` as the text.
 */
export function inverseColors(tokens: ThemeTokens): ThemeTokens["colors"] {
  if (tokens.inverse !== undefined) return tokens.inverse;
  const { neutral, "neutral-content": text } = tokens.colors;
  return {
    ...tokens.colors,
    "base-100": neutral,
    "base-200": neutral,
    "base-300": neutral,
    "base-content": text,
  };
}

/** `color` as the six lower-case hex digits a colour is typed and stored in: `#1f6feb` (#988). */
export function hexOf(color: Oklch): string {
  const { r, g, b } = oklchToSrgb(color);
  return `#${[r, g, b]
    .map((channel) =>
      Math.round(channel * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** `color` as a screen shows it: whole steps of red, green and blue, as its hex code has it. */
export const drawnColor = (color: Oklch): Oklch => hexToOklch(hexOf(color));

/** Whether `foreground` reads on `background`, as they are stored and as a screen draws them. */
export const readsOn = (foreground: Oklch, background: Oklch, needed: number) =>
  contrastRatio(foreground, background) >= needed &&
  contrastRatio(drawnColor(foreground), drawnColor(background)) >= needed;

/** How far a suggested shade's lightness moves at a time: about a percent of OKLCH's range. */
const SHADE_STEP = 0.01;

/**
 * The first of `color`'s lightnesses, darker then lighter, a step further away each time, for which
 * `pick` gives something, and what it gives; `color` itself isn't tried. None when none does.
 */
export function nearestLightness<T>(
  color: Oklch,
  pick: (shade: Oklch) => T | undefined,
): T | undefined {
  for (let moved = SHADE_STEP; moved <= 1; moved += SHADE_STEP) {
    for (const l of [color.l - moved, color.l + moved]) {
      if (l < 0 || l > 1) continue;
      const picked = pick({ ...color, l });
      if (picked !== undefined) return picked;
    }
  }
  return undefined;
}

/** A colour in OKLab: lightness and the two colour axes, where distances are perceptual. */
export type Lab = { readonly l: number; readonly a: number; readonly b: number };

/** `color` in OKLab. */
export const toLab = ({ l, c, h }: Oklch): Lab => {
  const radians = (h * Math.PI) / 180;
  return { l, a: c * Math.cos(radians), b: c * Math.sin(radians) };
};

/** An OKLab colour in OKLCH. */
export const toOklch = ({ l, a, b }: Lab): Oklch => {
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return { l, c: Math.hypot(a, b), h: h < 0 ? h + 360 : h };
};

/** The colour `share` of the way from one to the other, 0 to 1, as CSS mixes them in OKLab. */
export const mixed = ([from, to]: readonly [Lab, Lab], share: number): Lab => ({
  l: from.l + (to.l - from.l) * share,
  a: from.a + (to.a - from.a) * share,
  b: from.b + (to.b - from.b) * share,
});

/** How far apart two OKLab colours look: the square of their distance, which orders alike. */
export const labDistance = (x: Lab, y: Lab) =>
  (x.l - y.l) ** 2 + (x.a - y.a) ** 2 + (x.b - y.b) ** 2;

/**
 * Of `among`, the one whose colour looks nearest `color` (TC-4, #1222), measured in OKLab; the
 * first of those as near, and none of none.
 */
export function nearestColour<T extends { readonly color: Oklch }>(
  color: Oklch,
  among: readonly T[],
): T | undefined {
  const from = toLab(color);
  let nearest: T | undefined;
  let best = Number.POSITIVE_INFINITY;
  for (const each of among) {
    const far = labDistance(from, toLab(each.color));
    if (far < best) {
      best = far;
      nearest = each;
    }
  }
  return nearest;
}

/** `palette`'s colours as the theme shows them: reversed sections' are its own, or those it makes. */
export const shownColors = (
  tokens: ThemeTokens,
  palette: "colors" | "inverse",
): ThemeTokens["colors"] => (palette === "inverse" ? inverseColors(tokens) : tokens.colors);
