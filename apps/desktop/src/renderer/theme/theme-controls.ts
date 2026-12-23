import { t } from "@webforge/i18n/components";
import {
  isTokenSetting,
  THEME_SETTINGS,
  type ThemeSetting,
  type TokenSetting,
} from "@webforge/themes";
import { ROLE_NAMES } from "./theme-edits.js";
import { named } from "./theme-words.js";

/**
 * The words of the theme's settings, which `@webforge/themes` describes once (5.57, TS-17); their
 * fields' names are `editor/theme-field-name.ts`'s. A token added to the model's schema gets its setting
 * there, and its row once it has its words here: `theme.token.<id>`, each value's
 * `theme.token.<id>.<value>`, its group's `theme.group.<group>` and `theme.history.<group>`.
 */

/** Every token the Theme tab and Theme Studio offer as a choice, by group. */
export const TOKEN_CONTROLS: readonly TokenSetting[] = THEME_SETTINGS.filter(isTokenSetting);

/** A group's name: Buttons, Corners; its own id where it has none yet. */
export const groupLabel = (group: string): string => named(`theme.group.${group}`) ?? group;

/** A setting's name, as its row shows it. */
export function settingLabel(setting: ThemeSetting): string {
  switch (setting.kind) {
    case "theme":
      return t("theme.preset.label");
    case "colour":
      return t(ROLE_NAMES[setting.role]);
    case "ownColours":
      return t("theme.studio.own.title");
    case "pairing":
      return t("theme.fonts.pairing");
    case "font":
      return t(`theme.fonts.${setting.role}`);
    case "textScale":
      return t("theme.textScale");
    case "textStep":
      return t(`theme.textStyle.${setting.style}`);
    case "choice":
    case "toggle":
      return named(`theme.token.${setting.id}`) ?? setting.id;
  }
}

/** One of a token's values, in words. */
export const valueLabel = (setting: TokenSetting, value: string): string =>
  named(`theme.token.${setting.id}.${value}`) ?? value;

/**
 * A token's help line, where it has one (`theme.token.<id>.help`): Animations' (5.46), under its
 * row in the Theme tab and in Theme Studio.
 */
export const tokenHelp = (setting: TokenSetting): string | undefined =>
  named(`theme.token.${setting.id}.help`);
