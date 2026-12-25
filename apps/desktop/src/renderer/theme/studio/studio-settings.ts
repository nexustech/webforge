import { TEXT_STYLES } from "@webforge/model";
import { THEME_SETTINGS, type ThemeSetting, type TokenSetting } from "@webforge/themes";
import { TOKEN_CONTROLS } from "../theme-controls.js";

/**
 * Groups of tokens shown elsewhere in Theme Studio: links are with the text; the buttons' tokens
 * and the card style with the Button and Card looks in Components (3.12).
 */
const ELSEWHERE = new Set(["links", "buttons", "cards"]);

/**
 * What Theme Studio's Styles and Text tabs offer of the theme's settings (5.57, TS-17), as data:
 * the Styles tab the tokens by group, but those shown elsewhere; the Text tab each text style's
 * size, weight and line height, then links. The Components tab's tokens go with a kind's look
 * (`StudioComponents`); the Colours tab is drawn its own way.
 */
export const STUDIO_SETTINGS: {
  readonly styles: readonly TokenSetting[];
  readonly text: readonly ThemeSetting[];
} = {
  styles: TOKEN_CONTROLS.filter((setting) => !ELSEWHERE.has(setting.group)),
  text: [
    ...TEXT_STYLES.flatMap((style) =>
      THEME_SETTINGS.filter((setting) => setting.kind === "textStep" && setting.style === style),
    ),
    ...TOKEN_CONTROLS.filter((setting) => setting.group === "links"),
  ],
};
