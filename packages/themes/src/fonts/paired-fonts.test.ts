import type { ThemeTokens } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { THEME_PRESETS } from "../presets.js";
import { catalogueFont, FONT_PAIRINGS } from "./catalogue.js";
import { pairedFonts, pairingOf } from "./paired-fonts.js";

const lora = { family: "Lora", fallback: "serif" } as const;
const inter = { family: "Inter", fallback: "sans-serif" } as const;
const pacifico = { family: "Pacifico", fallback: "sans-serif" } as const;

describe("pairedFonts (F-DS-2, #644)", () => {
  it("gives every pairing's families, with the accent following the headings", () => {
    const fonts: ThemeTokens["fonts"] = { heading: lora, body: inter, accent: lora };
    for (const pairing of FONT_PAIRINGS) {
      const paired = pairedFonts(fonts, pairing);
      expect(paired.heading.family).toBe(catalogueFont(pairing.heading)?.family);
      expect(paired.body.family).toBe(catalogueFont(pairing.body)?.family);
      expect(paired.accent).toEqual(paired.heading);
      // And says which it is again, whatever the accent.
      expect(pairingOf({ ...paired, accent: pacifico })).toBe(pairing);
    }
    expect(pairingOf({ heading: pacifico, body: pacifico, accent: pacifico })).toBeUndefined();
  });

  it("keeps an accent chosen on its own", () => {
    const fonts: ThemeTokens["fonts"] = { heading: lora, body: inter, accent: pacifico };
    for (const pairing of FONT_PAIRINGS) {
      expect(pairedFonts(fonts, pairing).accent).toEqual(pacifico);
    }
  });

  it("changes nothing for a pairing of a family the catalogue lacks", () => {
    const fonts = THEME_PRESETS[0]?.fonts ?? { heading: lora, body: inter, accent: lora };
    expect(pairedFonts(fonts, { id: "gone", heading: "gone", body: "inter" })).toEqual(fonts);
  });
});
