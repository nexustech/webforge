import { THEME_SETTINGS, type ThemeSetting } from "@webforge/themes";

/**
 * The Theme tab's field for `setting`, by name (5.57): what the Edit panel's *Theme's: …* reveals
 * (CT-3) and what a change in the tab comes back as. The one place the names are made, in editor/
 * as both the tab and the Edit panel's provenance take them.
 */
export function themeFieldName(setting: ThemeSetting): string {
  switch (setting.kind) {
    case "theme":
      return "preset";
    case "colour":
      return setting.palette === "colors" ? `color.${setting.role}` : setting.id;
    case "textStep":
      return setting.part === "size" ? `textSize.${setting.style}` : setting.id;
    case "choice":
    case "toggle":
      return `token.${setting.id}`;
    default:
      return setting.id;
  }
}

/** The Theme tab's field name of the setting `id` (`radius.box`, `typeScale.h2.size`). */
export function themeFieldOf(id: string): string {
  const setting = THEME_SETTINGS.find((each) => each.id === id);
  if (setting === undefined) throw new Error(`No theme setting ${id}`);
  return themeFieldName(setting);
}
