import { DEFAULT_THEME, type ThemeTokens } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { THEME_PRESETS } from "./presets.js";
import { themeCss, themeShape, themeValuesCss } from "./theme-css.js";

// Every theme's CSS as it is (#1999): a change to how it's written must leave each file as it was,
// and a change to what a theme looks like shows here as the lines it moves.

/** The default theme with two colours of the person's own and lively animations, which no preset has. */
const OWN_AND_LIVELY: ThemeTokens = {
  ...DEFAULT_THEME,
  preset: "own-and-lively",
  ownColors: [
    { id: "sky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } },
    { id: "moss", name: "Moss", color: { l: 0.45, c: 0.09, h: 140 } },
  ],
  animations: "lively",
};

const THEMES = [...THEME_PRESETS, OWN_AND_LIVELY];

describe("every theme's CSS (#1999)", () => {
  it.each(THEMES.map((theme) => [theme.preset, theme] as const))("%s", async (preset, theme) => {
    await expect(themeCss(theme)).toMatchFileSnapshot(`../test/golden/${preset}.css`);
    await expect(themeValuesCss(theme, [])).toMatchFileSnapshot(
      `../test/golden/${preset}.values.css`,
    );
    await expect(`${JSON.stringify(themeShape(theme), null, 2)}\n`).toMatchFileSnapshot(
      `../test/golden/${preset}.shape.json`,
    );
  });
});
