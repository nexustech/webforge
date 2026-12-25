import type { FieldRenderer } from "@webforge/editor-ui";
import type { ThemeTokens } from "@webforge/model";
import { useId } from "react";
import { type FontSetting, fontSettingField } from "../theme-tab-fields.js";
import { SettingGroups, StudioRow, StudioSelect } from "./StudioRow.js";
import { STUDIO_SETTINGS } from "./studio-settings.js";

/** Takes a setting's new value, as the Theme tab's fields give it. */
type OnSetting = (setting: FontSetting, value: unknown) => void;

/** One setting's row, the same field as the Theme tab's: a list, or a font with its picker. */
function FieldSettingRow({
  setting,
  theme,
  onChange,
  FontField,
}: {
  readonly setting: FontSetting;
  readonly theme: ThemeTokens;
  readonly onChange: OnSetting;
  readonly FontField: FieldRenderer<"font">;
}) {
  const id = useId();
  const labelId = useId();
  const helpId = useId();
  const field = fontSettingField(setting, theme);
  const described = field.help === undefined ? {} : { helpId };
  return (
    <StudioRow
      id={setting.id}
      label={field.label}
      labelId={labelId}
      help={field.help}
      among={field.helpAmong}
      helpId={helpId}
    >
      {field.kind === "select" ? (
        <StudioSelect
          labelId={labelId}
          help={field.help}
          helpId={helpId}
          options={field.options}
          value={String(field.value)}
          onChange={(value) => onChange(setting, value)}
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
  return (
    <div className="mb-4">
      <SettingGroups
        settings={STUDIO_SETTINGS.fonts}
        row={(setting) => (
          <FieldSettingRow
            setting={setting}
            theme={theme}
            onChange={onChange}
            FontField={FontField}
          />
        )}
      />
    </div>
  );
}
