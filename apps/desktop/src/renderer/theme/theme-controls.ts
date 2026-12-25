import { t } from "@webforge/i18n/components";
import { TEXT_SIZES, type TextStyle, type ThemeTokens } from "@webforge/model";
import {
  isTokenSetting,
  LEADINGS,
  settingLabelKey,
  TEXT_PX,
  THEME_SETTINGS,
  type ThemeSetting,
  type TokenSetting,
  WEIGHTS,
} from "@webforge/themes";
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

/** A setting's name, as its row shows it: the words of its key; its own id where it has none yet. */
export const settingLabel = (setting: ThemeSetting): string =>
  named(settingLabelKey(setting)) ?? setting.id;

/** One of a token's values, in words. */
export const valueLabel = (setting: TokenSetting, value: string): string =>
  named(`theme.token.${setting.id}.${value}`) ?? value;

/** A setting of one part of one text style. */
export type TextStepSetting = Extract<ThemeSetting, { readonly kind: "textStep" }>;

/** The words of a text style's part's value: 48 px, Semibold, Relaxed. */
function textPartLabel(part: TextStepSetting["part"], value: string | number): string {
  const size = TEXT_SIZES.find((each) => each === value);
  if (part === "size" && size !== undefined)
    return t("theme.textSize.option", { px: TEXT_PX[size] });
  return named(`theme.studio.${part}.${value}`) ?? String(value);
}

/** A text style's part's values as a select's options, each in words. */
export const textPartOptions = ({ part, values }: TextStepSetting) =>
  values.map((value) => ({ value: String(value), label: textPartLabel(part, value) }));

/** The change of a text style's `part` to a select's `value`, if it is one of the part's values. */
export function textStepChange(
  part: TextStepSetting["part"],
  value: unknown,
): Partial<ThemeTokens["typeScale"][TextStyle]> | undefined {
  switch (part) {
    case "size": {
      const size = TEXT_SIZES.find((each) => each === value);
      return size === undefined ? undefined : { size };
    }
    case "weight": {
      const weight = WEIGHTS.find((each) => String(each) === value);
      return weight === undefined ? undefined : { weight };
    }
    case "leading": {
      const leading = LEADINGS.find((each) => each === value);
      return leading === undefined ? undefined : { leading };
    }
  }
}

/** A choice's values as a select's options, each in words. */
export const tokenOptions = (setting: TokenSetting & { readonly kind: "choice" }) =>
  setting.values.map((value) => ({ value, label: valueLabel(setting, value) }));

/**
 * A token's help line, where it has one (`theme.token.<id>.help`): Animations' (5.46), under its
 * row in the Theme tab and in Theme Studio.
 */
export const tokenHelp = (setting: TokenSetting): string | undefined =>
  named(`theme.token.${setting.id}.help`);
