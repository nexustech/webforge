import type { ThemeTokens } from "@webforge/model";
import { colors, ok, typeScale, WHITE } from "./palette.js";

/**
 * Neon: dark and electric, for a repair shop, a games café or a DJ. Blue-black pages, pale text, a
 * hot magenta brand colour with cyan and lime, and Unbounded's wide headings over Space Grotesk
 * (the "electric" pairing), with Space Mono for small labels. Square corners, outlined cards,
 * square filled buttons, compact spacing, a little grain and every second section a shade lighter.
 * Its reversed sections are pale, where lime becomes a dark green that can be read.
 */
const neon: ThemeTokens = {
  preset: "neon",
  scheme: "dark",
  colors: colors(
    {
      surfaces: [ok(0.16, 0.03, 285), ok(0.2, 0.035, 285), ok(0.25, 0.04, 285)],
      text: ok(0.96, 0.01, 285),
      primary: [ok(0.72, 0.24, 345), ok(0.16, 0.03, 285)],
      secondary: [ok(0.85, 0.14, 200), ok(0.16, 0.03, 285)],
      accent: [ok(0.9, 0.21, 125), ok(0.16, 0.03, 285)],
      neutral: [ok(0.95, 0.01, 285), ok(0.16, 0.03, 285)],
    },
    "dark",
  ),
  inverse: colors(
    {
      surfaces: [ok(0.98, 0.008, 300), ok(0.95, 0.015, 300), ok(0.91, 0.022, 300)],
      text: ok(0.22, 0.04, 285),
      primary: [ok(0.5, 0.22, 345), WHITE],
      secondary: [ok(0.47, 0.09, 220), WHITE],
      accent: [ok(0.46, 0.13, 135), WHITE],
      neutral: [ok(0.22, 0.04, 285), ok(0.98, 0.008, 300)],
    },
    "light",
  ),
  fonts: {
    heading: { family: "Unbounded", fallback: "sans-serif" },
    body: { family: "Space Grotesk", fallback: "sans-serif" },
    accent: { family: "Space Mono", fallback: "monospace" },
  },
  radius: { box: "none", field: "none", selector: "none" },
  border: "thin",
  effects: { depth: false, noise: true },
  spacing: "compact",
  typeScale: typeScale(700, "5xl"),
  links: { underline: "always" },
  buttons: { shape: "square", size: "m", style: "filled" },
  shadow: "none",
  headings: { case: "normal", tracking: "normal" },
  cards: { style: "outlined" },
  images: { corners: "square" },
  sections: { rhythm: "alternating" },
};

/**
 * The curated themes after the first twelve (#1556): bolder ones, each drawn for a template of its
 * own (Repair: Neon). Still no two with the same heading font style or colour character, where a
 * dark theme with a vivid brand colour counts apart from a dark and muted one (PH2-15, amended
 * 27 Dec 2026).
 */
export const CURATED_THEMES_D: readonly ThemeTokens[] = [neon];
