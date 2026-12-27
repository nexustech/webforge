import type { ThemeTokens } from "@webforge/model";
import { CURATED_THEMES, hexToOklch } from "@webforge/themes";

const linen = CURATED_THEMES.find((theme) => theme.preset === "linen");
if (linen === undefined) throw new Error("No theme is called linen.");

/**
 * Linen with two colours of the person's own (TC-1a), which its reversed sections' three surfaces
 * are too close to as chosen (#2946). Its stylesheet is written beside the presets'
 * (.storybook/theme-gallery.ts), for the theme stories alone: it isn't in the toolbar.
 */
export const OWN_COLOURS_THEME: ThemeTokens = {
  ...linen,
  preset: "linen-own-colours",
  ownColors: [
    { id: "blue", name: "Blue", color: hexToOklch("#1f6feb") },
    { id: "orange", name: "Orange", color: hexToOklch("#e67e22") },
  ],
};
