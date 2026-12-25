import type { ThemeTokens } from "@webforge/model";
import type { TokenSetting } from "@webforge/themes";
import { SettingGroups } from "./StudioRow.js";
import { STUDIO_SETTINGS } from "./studio-settings.js";
import { TokenRow } from "./TokenRow.js";

/**
 * Theme Studio's styles (F-DS-7): the theme's other tokens by group, from the model's schema as
 * the Theme tab has them, the corner and shadow scales drawn as samples. Each change is one step.
 */
export function StudioStyles({
  theme,
  onChange,
}: {
  readonly theme: ThemeTokens;
  readonly onChange: (control: TokenSetting, value: unknown) => void;
}) {
  return (
    <SettingGroups
      settings={STUDIO_SETTINGS.styles}
      row={(control) => <TokenRow control={control} theme={theme} onChange={onChange} />}
    />
  );
}
