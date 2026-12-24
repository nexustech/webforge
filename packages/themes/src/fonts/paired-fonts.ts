import type { FontRef, ThemeTokens } from "@webforge/model";
import { catalogueFont, FONT_PAIRINGS, type FontPairing, fontRefOf } from "./catalogue.js";

/** A theme's fonts: the headings', the body text's and the accent's. */
type ThemeFonts = Readonly<ThemeTokens["fonts"]>;

/**
 * `fonts` with `heading` for the headings. An accent that is still the headings' font, as the
 * built-in themes and older sites have it until someone picks one, goes with them; one picked on
 * its own stays (#644). Otherwise a change of headings would leave the accent a font nobody chose.
 */
export function withHeading(fonts: ThemeFonts, heading: FontRef): ThemeTokens["fonts"] {
  const follows = fonts.accent.family === fonts.heading.family;
  return { ...fonts, heading, accent: follows ? heading : fonts.accent };
}

/**
 * `fonts` with the headings' and body text's set to a tested pairing's (F-DS-2), the accent with
 * the headings while it is their font ({@link withHeading}): the one rule for a pairing, for the
 * Theme tab and for an AI (#2109). As they were, for a pairing of a family the catalogue lacks.
 */
export function pairedFonts(fonts: ThemeFonts, pairing: FontPairing): ThemeTokens["fonts"] {
  const heading = catalogueFont(pairing.heading);
  const body = catalogueFont(pairing.body);
  if (heading === undefined || body === undefined) return { ...fonts };
  return { ...withHeading(fonts, fontRefOf(heading)), body: fontRefOf(body) };
}

/** The tested pairing `fonts` are, by the headings' and body text's families, if they are one. */
export const pairingOf = (fonts: ThemeFonts): FontPairing | undefined =>
  FONT_PAIRINGS.find(
    ({ heading, body }) =>
      catalogueFont(heading)?.family === fonts.heading.family &&
      catalogueFont(body)?.family === fonts.body.family,
  );
