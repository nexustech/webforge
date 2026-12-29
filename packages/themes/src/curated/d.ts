import type { ThemeTokens } from "@webforge/model";
import { colors, ok, typeScale, WHITE } from "./palette.js";

/**
 * Neon: dark and electric, for a repair shop, a games café or a DJ. Blue-black pages, pale text, a
 * hot magenta brand colour with cyan and lime, and Unbounded's wide headings over Space Grotesk
 * (the "electric" pairing), with Space Mono for small labels. Square corners, outlined cards,
 * square filled buttons, compact spacing and every second section a shade lighter.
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
  effects: { depth: false, noise: false },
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
 * Ember: dark and warm, for an evening restaurant, a wine bar or a supper club. Deep wine pages,
 * cream text, a brass brand colour with clay and sage, and Fraunces headings over Inter (the
 * "editorial" pairing). Small corners, outlined cards, rounded filled buttons and every second
 * section a shade lighter. Its reversed sections are cream, where the brass becomes a dark gold.
 */
const ember: ThemeTokens = {
  preset: "ember",
  scheme: "dark",
  colors: colors(
    {
      surfaces: [ok(0.2, 0.045, 15), ok(0.24, 0.05, 15), ok(0.29, 0.055, 15)],
      text: ok(0.95, 0.015, 75),
      primary: [ok(0.8, 0.11, 85), ok(0.2, 0.045, 15)],
      secondary: [ok(0.78, 0.09, 40), ok(0.2, 0.045, 15)],
      accent: [ok(0.8, 0.06, 130), ok(0.2, 0.045, 15)],
      neutral: [ok(0.94, 0.02, 75), ok(0.2, 0.045, 15)],
    },
    "dark",
  ),
  inverse: colors(
    {
      surfaces: [ok(0.97, 0.012, 75), ok(0.94, 0.018, 75), ok(0.9, 0.024, 75)],
      text: ok(0.27, 0.05, 15),
      primary: [ok(0.46, 0.09, 75), WHITE],
      secondary: [ok(0.46, 0.13, 25), WHITE],
      accent: [ok(0.45, 0.06, 140), WHITE],
      neutral: [ok(0.27, 0.05, 15), ok(0.97, 0.012, 75)],
    },
    "light",
  ),
  fonts: {
    heading: { family: "Fraunces", fallback: "serif" },
    body: { family: "Inter", fallback: "sans-serif" },
    accent: { family: "Fraunces", fallback: "serif" },
  },
  radius: { box: "s", field: "s", selector: "s" },
  border: "thin",
  effects: { depth: false, noise: false },
  spacing: "normal",
  typeScale: typeScale(500, "5xl"),
  links: { underline: "always" },
  buttons: { shape: "rounded", size: "m", style: "filled" },
  shadow: "none",
  headings: { case: "normal", tracking: "tight" },
  cards: { style: "outlined" },
  images: { corners: "square" },
  sections: { rhythm: "alternating" },
};

/**
 * The curated themes after the first twelve (#1556): bolder ones, each drawn for a template of its
 * own (Repair: Neon, Restaurant: Ember). Still no two with the same heading font style or colour character, where a
 * dark theme with a vivid brand colour counts apart from a dark and muted one (PH2-15, amended
 * 27 Dec 2026).
 */
export const CURATED_THEMES_D: readonly ThemeTokens[] = [neon, ember];
