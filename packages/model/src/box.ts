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

/**
 * Padding or margin per side (1.32): a token for each side set, the component's default for each
 * side left out.
 */
export const boxValueSchema = z.strictObject({
  top: spacingTokenSchema.optional(),
  right: spacingTokenSchema.optional(),
  bottom: spacingTokenSchema.optional(),
  left: spacingTokenSchema.optional(),
});

/** See {@link boxValueSchema}. */
export type BoxValue = z.infer<typeof boxValueSchema>;

/**
 * `box` with each of `sides` set to `token`, or unset (each side its element's own spacing, the
 * Edit panel's _Default_) for `undefined`; its other sides as they were. The canvas's spacing grips
 * and their picker set sides with it (1.32, #1830).
 */
export function boxWithSides(
  box: BoxValue,
  sides: readonly BoxSide[],
  token: SpacingToken | undefined,
): BoxValue {
  const next: { -readonly [K in BoxSide]?: SpacingToken } = {};
  for (const side of BOX_SIDES) {
    const size = sides.includes(side) ? token : box[side];
    if (size !== undefined) next[side] = size;
  }
  return next;
}

/**
 * The box a stored value holds; nothing set (every side its default) for anything else. A
 * Section's padding saved before 1.32 as one size is migrated by format 6 (`MIGRATIONS[5]`).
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
