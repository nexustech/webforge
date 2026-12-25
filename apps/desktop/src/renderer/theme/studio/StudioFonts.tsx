import { type FieldRenderer, Select } from "@webforge/editor-ui";
import type { ThemeTokens } from "@webforge/model";
import type { ThemeSetting } from "@webforge/themes";
import { useId } from "react";
import { groupLabel } from "../theme-controls.js";
import { themeFieldOf } from "../theme-tab-fields.js";
import { StudioRow } from "./StudioRow.js";
import { STUDIO_SETTINGS } from "./studio-settings.js";

/** Takes a setting's new value, as the Theme tab's fields give it. */
type OnSetting = (setting: ThemeSetting, value: unknown) => void;

/** One setting's row, the same field as the Theme tab's: a list, or a font with its picker. */
function FieldSettingRow({
  setting,
  theme,
  onChange,
  FontField,
}: {
  readonly setting: ThemeSetting;
  readonly theme: ThemeTokens;
  readonly onChange: OnSetting;
  readonly FontField: FieldRenderer<"font">;
}) {
  const id = useId();
  const labelId = useId();
  const helpId = useId();
  const field = themeFieldOf(setting, theme);
  const described = field.help === undefined ? {} : { helpId };
  return (
    <StudioRow
      id={setting.id}
      label={field.label}
      labelId={labelId}
      help={field.help}
      helpId={helpId}
    >
      {field.kind === "select" ? (
        <Select
          id={id}
          aria-labelledby={labelId}
          {...(field.help === undefined ? {} : { "aria-describedby": helpId })}
          className="h-7 w-44 text-xs"
          options={field.options}
          value={String(field.value)}
          onChange={(event) => onChange(setting, event.currentTarget.value)}
        />
      ) : null}
      {field.kind === "font" ? (
        <div className="max-w-56">
          <FontField
            id={id}
            labelId={labelId}
            {...described}
            field={field}
            value={field.value}
            onChange={(value) => onChange(setting, value)}
            // Each choice is its own step as it's made.
            onCommit={() => undefined}
          />
        </div>
      ) : null}
    </StudioRow>
  );
}

/**
 * Theme Studio's fonts and the size of all the text (5.60, TS-23), above the table of each kind of
 * text: the Theme tab's own fields, by their groups.
 */
export function StudioFonts({
  theme,
  onChange,
  FontField,
}: {
  readonly theme: ThemeTokens;
  readonly onChange: OnSetting;
  /** Draws a font and its picker: the Theme tab's (`fontField`). */
  readonly FontField: FieldRenderer<"font">;
}) {
  const groups = [...new Set(STUDIO_SETTINGS.fonts.map(({ group }) => group))];
  return (
    <div className="mb-4 flex flex-col gap-3">
      {groups.map((group) => (
        <section key={group} aria-label={groupLabel(group)}>
          <h3 className="m-0 mb-1 text-xs font-semibold">{groupLabel(group)}</h3>
          {STUDIO_SETTINGS.fonts
            .filter((setting) => setting.group === group)
            .map((setting) => (
              <FieldSettingRow
                key={setting.id}
                setting={setting}
                theme={theme}
                onChange={onChange}
                FontField={FontField}
              />
            ))}
        </section>
      ))}
    </div>
  );
}
