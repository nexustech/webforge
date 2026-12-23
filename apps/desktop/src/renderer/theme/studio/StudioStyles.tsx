import type { ThemeTokens } from "@webforge/model";
import type { TokenSetting } from "@webforge/themes";
import { groupLabel } from "../theme-controls.js";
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
  const groups = [...new Set(STUDIO_SETTINGS.styles.map((control) => control.group))];
  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <section key={group} aria-label={groupLabel(group)}>
          <h3 className="m-0 mb-1 text-xs font-semibold">{groupLabel(group)}</h3>
          {STUDIO_SETTINGS.styles
            .filter((control) => control.group === group)
            .map((control) => (
              <TokenRow key={control.id} control={control} theme={theme} onChange={onChange} />
            ))}
        </section>
      ))}
    </div>
  );
}
