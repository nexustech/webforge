import { TEXT_STYLES } from "@webforge/model";
import { THEME_SETTINGS, type ThemeSetting, type TokenSetting } from "@webforge/themes";
import { TOKEN_CONTROLS } from "../theme-controls.js";

/**
 * Groups of tokens shown elsewhere in Theme Studio: links are with the text; the buttons' tokens
 * and the card style with the Button and Card looks in Components (3.12).
 */
const ELSEWHERE = new Set(["links", "buttons", "cards"]);

/**
 * What Theme Studio offers of the theme's settings (5.57, TS-17), as data: between its tabs, every
 * one, as the Theme tab has (TS-23; `parity.test.tsx`). Themes has the theme list, as cards;
 * Colours the page's, reversed sections' and the person's own; Text the fonts and the size of all
 * the text, then each text style's size, weight and line height, then links; Styles the tokens by
 * group, but those shown elsewhere; and Sections and elements the tokens that go with a kind's look
 * (`StudioComponents`). A setting with a place in none is missing from Theme Studio.
 */
export const STUDIO_SETTINGS: {
  readonly themes: readonly ThemeSetting[];
  readonly colors: readonly ThemeSetting[];
  readonly fonts: readonly ThemeSetting[];
  readonly styles: readonly TokenSetting[];
  readonly text: readonly ThemeSetting[];
  readonly components: readonly TokenSetting[];
} = {
  themes: THEME_SETTINGS.filter(({ kind }) => kind === "theme"),
  colors: THEME_SETTINGS.filter(({ kind }) => kind === "colour" || kind === "ownColours"),
  fonts: THEME_SETTINGS.filter(({ kind }) => ["pairing", "font", "textScale"].includes(kind)),
  styles: TOKEN_CONTROLS.filter((setting) => !ELSEWHERE.has(setting.group)),
  text: [
    ...TEXT_STYLES.flatMap((style) =>
      THEME_SETTINGS.filter((setting) => setting.kind === "textStep" && setting.style === style),
    ),
    ...TOKEN_CONTROLS.filter((setting) => setting.group === "links"),
  ],
  components: TOKEN_CONTROLS.filter((setting) => ["buttons", "cards"].includes(setting.group)),
};
