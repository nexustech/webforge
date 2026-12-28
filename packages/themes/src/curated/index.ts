import type { ThemeTokens } from "@webforge/model";
import { CURATED_THEMES_A } from "./a.js";
import { CURATED_THEMES_B } from "./b.js";
import { CURATED_THEMES_C } from "./c.js";
import { CURATED_THEMES_D } from "./d.js";

/**
 * Webforge's curated themes (2.13, S3): hand-tuned presets with a font pairing, corners, cards,
 * headings, buttons and spacing of their own, each with reversed sections of its own. They come in
 * batches, one file each: three of four (2.13a, 2.13b, 2.13c), so the streams that drew them never
 * edited the same one, and those added since (#1556).
 */
export const CURATED_THEMES: readonly ThemeTokens[] = [
  ...CURATED_THEMES_A,
  ...CURATED_THEMES_B,
  ...CURATED_THEMES_C,
  ...CURATED_THEMES_D,
];

export { CURATED_THEMES_A, CURATED_THEMES_B, CURATED_THEMES_C, CURATED_THEMES_D };

/**
 * The batches, each the product owner's unit of review (PH2-15): no two themes in one share a
 * heading font style or a colour character, which `themes.test.ts` holds each batch to.
 */
export const CURATED_BATCHES: readonly (readonly ThemeTokens[])[] = [
  CURATED_THEMES_A,
  CURATED_THEMES_B,
  CURATED_THEMES_C,
  CURATED_THEMES_D,
];
