/**
 * A picture's shapes (3.19, PF-2), for the Image and a Gallery's pictures (#1531): its own
 * (Original), or one it is cut to fill around its focal point (F-ED-21), its width ÷ its height; or,
 * for the Image only, a set height across its width.
 */
export const IMAGE_SHAPES = [
  "original",
  "square",
  "landscape",
  "wide",
  "portrait",
  "height",
] as const;
export type ImageShape = (typeof IMAGE_SHAPES)[number];

/** The shapes a picture is cut to, which a Gallery's Shape offers (#1531). */
export const CUT_SHAPES = ["square", "landscape", "wide", "portrait"] as const;
export type CutShape = (typeof CUT_SHAPES)[number];

/**
 * Each shape cut to a ratio, its width ÷ its height, and its classes, all of them setting the
 * picture's height and shape, so one device's replace another's. Original keeps the picture's
 * own. Nothing sets `--picture-ratio` since #3230, so its class is `aspect-auto`: it's kept because
 * published pages have it, and a new build of one shouldn't change for its name.
 */
export const IMAGE_SHAPE = {
  original: { classes: "h-auto aspect-[var(--picture-ratio,auto)]", ratio: undefined },
  square: { classes: "h-auto aspect-square", ratio: 1 },
  landscape: { classes: "h-auto aspect-4/3", ratio: 4 / 3 },
  wide: { classes: "h-auto aspect-video", ratio: 16 / 9 },
  portrait: { classes: "h-auto aspect-3/4", ratio: 3 / 4 },
} as const satisfies Record<Exclude<ImageShape, "height">, unknown>;
