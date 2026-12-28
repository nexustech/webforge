import type { TextStyle, ThemeTokens } from "@webforge/model";
import { AA_LARGE, AA_TEXT } from "./colors.js";

/** Tailwind's text sizes in CSS pixels, as the type scale names them. */
export const TEXT_PX: Readonly<Record<ThemeTokens["typeScale"][TextStyle]["size"], number>> = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  "2xl": 24,
  "3xl": 30,
  "4xl": 36,
  "5xl": 48,
  "6xl": 60,
};

/**
 * The least contrast WCAG AA asks of text in `styles` (F-DS-2): 3:1 for large text (at least 24 px,
 * or 18.66 px when bold), 4.5:1 for any other. Text set in several styles (a size per device)
 * needs what its smallest needs; text whose style isn't known, 4.5:1. The Edit panel's colour
 * field and Site Check ask the same (#670).
 */
export function contrastNeeded(theme: ThemeTokens, styles: readonly TextStyle[]): number {
  if (styles.length === 0) return AA_TEXT;
  return Math.max(
    ...styles.map((style) => {
      const { size, weight } = theme.typeScale[style];
      const px = TEXT_PX[size];
      return px >= 24 || (px >= 18.66 && weight >= 700) ? AA_LARGE : AA_TEXT;
    }),
  );
}
