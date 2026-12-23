import { z } from "zod";
import { isResponsiveValue, type Responsive, type ResponsiveValue } from "./responsive.js";

/** The sides of a box (1.32), in CSS order. */
export const BOX_SIDES = ["top", "right", "bottom", "left"] as const;

/** One side of a box. */
export type BoxSide = (typeof BOX_SIDES)[number];

/**
 * The class of the column that holds a section's padding when the section, a band across the
 * page, holds none itself (#643): the site's markup gives it, and the editor's padding grips and
 * the E2E tests measure it. Here, in the lowest package, so a test can read it without the site's
 * components (#1830).
 */
export const PADDED_COLUMN_CLASS = "site-section-column";

/** The side across from each. */
export const OPPOSITE_SIDE: Readonly<Record<BoxSide, BoxSide>> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

/** Which of a field's sides a change sets: one side, that and the side across, or every side. */
export type BoxScope = "side" | "pair" | "every";

/**
 * The sides `scope` sets of a field with `sides`, from `side`: the side alone; it and the side
 * across, where the field has that; or every side it has. The canvas's grips (with Shift, or
 * Ctrl/Cmd+Shift held) and their picker choose sides by it (1.32, #1830).
 */
export function sidesFor(
  scope: BoxScope,
  side: BoxSide,
  sides: readonly BoxSide[],
): readonly BoxSide[] {
  if (scope === "every") return sides;
  const across = OPPOSITE_SIDE[side];
  return scope === "pair" && sides.includes(across) ? [side, across] : [side];
}

/** The spacing tokens a side can take, smallest first (C4): users choose a size, never a value. */
export const SPACING_TOKENS = ["none", "s", "m", "l", "xl"] as const;

/** One spacing token. */
export type SpacingToken = (typeof SPACING_TOKENS)[number];

const spacingTokenSchema = z.enum(SPACING_TOKENS);

/** The most CSS pixels a side can be typed as (C4a). */
export const BOX_PX_MAX = 400;

/**
 * What one side of a box holds: a size, or, typed in Advanced mode, a whole number of CSS pixels
 * from 0 to {@link BOX_PX_MAX} (C4a, #1830: the one exception to C4's sizes only).
 */
export type BoxSize = SpacingToken | number;

// Its `id` makes JSON Schema define it once, in `$defs`, where a box's four sides on each device
// would otherwise repeat it: the AI apps read a padding or margin field at half the size (#1250).
const boxSizeSchema = z
  .union([spacingTokenSchema, z.number().int().min(0).max(BOX_PX_MAX)])
  .meta({ id: "boxSide" });

/**
 * The choice that leaves a side unset, so it takes its element's own spacing: the Edit panel's and
 * the grip picker's _Default_. Never stored.
 */
export const BOX_DEFAULT = "default";

/** The choice that shows a side holds px (C4a): checked, never chosen to set anything. Never stored. */
export const BOX_CUSTOM = "custom";

/**
 * The choice a side's `size` shows chosen, among {@link BOX_DEFAULT}, the sizes and
 * {@link BOX_CUSTOM} for px: the Edit panel's Space fields and the grip picker both show it so.
 */
export function boxChoiceOf(size: BoxSize | undefined): string {
  if (size === undefined) return BOX_DEFAULT;
  return typeof size === "number" ? BOX_CUSTOM : size;
}

/** The px a side holds, if it holds px rather than a size or nothing (C4a). */
export function boxSizePx(size: BoxSize | undefined): number | undefined {
  return typeof size === "number" ? size : undefined;
}

/**
 * The size a choice sets, {@link boxChoiceOf}'s other way: a size's token, or `undefined` (the side
 * unset) for {@link BOX_DEFAULT}. Never px: Custom sets nothing, and px are typed.
 */
export function boxSizeOfChoice(choice: string): SpacingToken | undefined {
  return SPACING_TOKENS.find((token) => token === choice);
}

/**
 * The px a person typed for a side (C4a): a whole number from 0 to {@link BOX_PX_MAX}, spaces
 * around it allowed; `undefined` for anything else, which the field says how to put right.
 */
export function boxPxOf(typed: string): number | undefined {
  const text = typed.trim();
  if (!/^\d+$/.test(text)) return undefined;
  const px = Number(text);
  return px <= BOX_PX_MAX ? px : undefined;
}

/**
 * Padding or margin per side (1.32): a size for each side set, the component's default for each
 * side left out. Since format 23 a side may hold px instead (C4a).
 */
export const boxValueSchema = z.strictObject({
  top: boxSizeSchema.optional(),
  right: boxSizeSchema.optional(),
  bottom: boxSizeSchema.optional(),
  left: boxSizeSchema.optional(),
});

/** See {@link boxValueSchema}. */
export type BoxValue = z.infer<typeof boxValueSchema>;

/**
 * `box` with each of `sides` set to `size`, a token or px, or unset (each side its element's own
 * spacing, the _Default_) for `undefined`; its other sides as they were. The canvas's spacing grips,
 * their picker and the Edit panel's Space fields set sides with it (1.32, #1830).
 */
export function boxWithSides(
  box: BoxValue,
  sides: readonly BoxSide[],
  size: BoxSize | undefined,
): BoxValue {
  const next: { -readonly [K in BoxSide]?: BoxSize } = {};
  for (const side of BOX_SIDES) {
    const kept = sides.includes(side) ? size : box[side];
    if (kept !== undefined) next[side] = kept;
  }
  return next;
}

/**
 * The box a stored value holds; nothing set (every side its default) for anything else. A
 * Section's padding saved before 1.32 as one size was migrated by format 6, before the floor (5.53).
 */
export function boxValueOf(value: unknown): BoxValue {
  const parsed = boxValueSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

/** A stored box field, per device or not, with every device's value read by {@link boxValueOf}. */
export function responsiveBoxOf(value: unknown): Responsive<BoxValue> {
  if (!isResponsiveValue(value as Responsive<unknown>)) {
    return boxValueOf(value);
  }
  const { desktop, tablet, mobile } = (value as ResponsiveValue<unknown>).$responsive;
  return {
    $responsive: {
      desktop: boxValueOf(desktop),
      ...(tablet === undefined ? {} : { tablet: boxValueOf(tablet) }),
      ...(mobile === undefined ? {} : { mobile: boxValueOf(mobile) }),
    },
  };
}
