import { TEXT_STYLES } from "@webforge/model";
import { THEME_SETTINGS, type ThemeSetting, type TokenSetting } from "@webforge/themes";
import { TOKEN_CONTROLS } from "../theme-controls.js";
import { type FontSetting, isFontSetting } from "../theme-tab-fields.js";

/**
 * Groups of tokens shown elsewhere in Theme Studio: links are with the text; the buttons' tokens
 * and the card style with the Button and Card looks in Components (3.12).
 */
const ELSEWHERE = new Set(["links", "buttons", "cards"]);

/**
 * What Theme Studio's Text and Styles tabs offer of the theme's settings (5.57, TS-17), as data:
 * Text the fonts and the size of all the text, then each text style's size, weight and line height,
 * then links; Styles the tokens by group, but those shown elsewhere. Themes, Colours, and Sections
 * and elements are drawn their own way. Between its tabs Theme Studio has every setting, as the
 * Theme tab has (TS-23): `parity.test.tsx` reads what each draws.
 */
export const STUDIO_SETTINGS: {
  readonly fonts: readonly FontSetting[];
  readonly styles: readonly TokenSetting[];
  readonly text: readonly ThemeSetting[];
} = {
  fonts: THEME_SETTINGS.filter(isFontSetting),
  styles: TOKEN_CONTROLS.filter((setting) => !ELSEWHERE.has(setting.group)),
  text: [
    ...TEXT_STYLES.flatMap((style) =>
      THEME_SETTINGS.filter((setting) => setting.kind === "textStep" && setting.style === style),
    ),
    ...TOKEN_CONTROLS.filter((setting) => setting.group === "links"),
  ],
};
