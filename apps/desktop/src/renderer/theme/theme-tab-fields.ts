import type { EditPanelField } from "@webforge/editor-ui";
import { optionsOf, t } from "@webforge/i18n/components";
import {
  type ColorRole,
  fontRefSchema,
  oklchSchema,
  TEXT_SIZES,
  type ThemeTokens,
} from "@webforge/model";
import {
  type ContrastIssue,
  contrastIssues,
  FONT_PAIRINGS,
  isEssentialColour,
  looksAsBuiltIn,
  pairingOf,
  readableShade,
  TEXT_PX,
  TEXT_SCALES,
  THEME_PRESETS,
  THEME_SETTINGS,
  type ThemeSetting,
  textScaleOf,
  themePreset,
  tokenValue,
} from "@webforge/themes";
import type { OwnTheme } from "../../shared/ipc/themes.js";
import type { EditorSession } from "../editor/editor-session.js";
import { themeFieldName } from "../editor/theme-field-name.js";
import { followThemeChange } from "../editor/theme-preview.js";
import { pairingAbout, pairingName, presetAbout, presetName } from "../shell/theme-names.js";
import { contrastWarnings } from "./contrast-warnings.js";
import { groupLabel, settingLabel, tokenHelp, tokenOptions } from "./theme-controls.js";
import {
  setColor,
  setFont,
  setPairing,
  setTextScale,
  setTextSize,
  setToken,
  switchPreset,
  type ThemeAsks,
} from "./theme-edits.js";

/**
 * The Theme tab's fields, drawn from the theme's settings as `@webforge/themes` describes them
 * (5.57, TS-17), and its changes, taken back to the setting each is for. No React: `ThemePanel`
 * draws what this gives.
 */

/** The pairing value of fonts that are no pairing: the person's own choice. */
const OWN_PAIRING = "own";

/** Simple mode's text size value of sizes set one by one, in Theme Studio or Advanced mode. */
const OWN_SCALE = "own";

/** A text style's size: what Advanced mode's tab shows of the type scale. */
const isSize = (setting: ThemeSetting) => setting.kind === "textStep" && setting.part === "size";

/** Every setting either mode's tab shows: what a change can come back for. */
const SHOWN: readonly ThemeSetting[] = THEME_SETTINGS.filter(
  (setting) => setting.essential || isSize(setting),
);

/**
 * The settings the Theme tab shows, in its order: the one place Simple and Advanced mode differ.
 * Simple mode shows the essentials, with one Text size for the site (LF-16); Advanced mode a size
 * for each text style in its place.
 */
export const themeTabSettings = (advanced: boolean): readonly ThemeSetting[] =>
  SHOWN.filter((setting) => (advanced ? setting.kind !== "textScale" : setting.essential));

/** The setting the Theme tab's field `name` is for, in either mode. */
export const themeTabSettingOf = (name: string): ThemeSetting | undefined =>
  SHOWN.find((setting) => themeFieldName(setting) === name);

/**
 * The field that shows field `name` in the tab in its mode: its own, or the field of the setting
 * that covers it there. Simple mode's one Text size is what a style's size lands on (LF-16), so the
 * Edit panel's "Theme's: Heading 2" still reaches what sets it.
 */
export function shownField(name: string, advanced: boolean): string {
  const shown = themeTabSettings(advanced);
  const setting = themeTabSettingOf(name);
  if (setting === undefined || shown.includes(setting)) return name;
  const cover = shown.find((each) => setting.covers.every((path) => each.covers.includes(path)));
  return cover === undefined ? name : themeFieldName(cover);
}

/** The theme list's value of one of the person's own themes (2.23): `own:<id>`. */
const ownValue = (theme: Pick<OwnTheme, "own">) => `own:${theme.own.id}`;

/** A shade of `role` that reads with every colour it's used with, where it doesn't (#1174). */
function suggestedShade(theme: ThemeTokens, role: ColorRole) {
  const shade = readableShade(theme, role);
  if (shade === undefined) return undefined;
  const darker = shade.l < theme.colors[role].l;
  return { value: shade, label: t(darker ? "theme.contrast.darker" : "theme.contrast.lighter") };
}

/** What a field is drawn from: the theme, the person's own themes, the mode, its contrast. */
type FieldContext = {
  readonly theme: ThemeTokens;
  readonly own: readonly OwnTheme[];
  readonly advanced: boolean;
  readonly issues: readonly ContrastIssue[];
};

/** The theme list (2.23): the person's own first, a preset this app doesn't list, the built-in. */
function presetOptions({ theme, own }: FieldContext) {
  // A preset this app doesn't list (from a newer version's file) is still shown as the theme's.
  const listed =
    theme.own !== undefined || THEME_PRESETS.some((preset) => preset.preset === theme.preset);
  return [
    ...own.map((each) => ({ label: each.own.name, value: ownValue(each) })),
    ...(listed ? [] : [{ label: theme.preset, value: theme.preset }]),
    ...THEME_PRESETS.map((preset) => ({ label: presetName(preset.preset), value: preset.preset })),
  ];
}

/**
 * What the line under the theme list says (#2109): a built-in theme's words only while the site
 * looks as it does. The person's own, or a built-in one an AI or a brand colour has changed, may
 * look nothing like it: that says which theme it began as. None for one this app doesn't list.
 */
function themeAbout(theme: ThemeTokens): string | undefined {
  const about = presetAbout(theme.preset);
  if (about === undefined) return undefined;
  const name = presetName(theme.preset);
  if (theme.own !== undefined) return t("theme.preset.ownAbout", { name });
  return looksAsBuiltIn(theme) ? about : t("theme.preset.changedAbout", { name });
}

/** Every line {@link themeAbout} may say, for the room they take. */
const themeLines = () =>
  THEME_PRESETS.flatMap(({ preset }) => {
    const name = presetName(preset);
    return [
      presetAbout(preset) ?? "",
      t("theme.preset.ownAbout", { name }),
      t("theme.preset.changedAbout", { name }),
    ];
  });

/** Every line under the font pairings, for the room they take. */
const pairingLines = () => [
  ...FONT_PAIRINGS.map(({ id }) => pairingAbout(id) ?? ""),
  t("theme.fonts.ownAbout"),
];

/** `setting`'s field in the Theme tab, or none for a setting the tab doesn't draw. */
function themeTabField(setting: ThemeSetting, context: FieldContext): EditPanelField | undefined {
  const { theme, advanced } = context;
  const common = {
    name: themeFieldName(setting),
    group: "content" as const,
    optionGroup: { id: setting.group, label: groupLabel(setting.group) },
    label: settingLabel(setting),
  };
  switch (setting.kind) {
    case "theme": {
      const about = themeAbout(theme);
      return {
        kind: "select",
        ...common,
        ...(about === undefined ? {} : { help: about, helpAmong: themeLines() }),
        options: presetOptions(context),
        value: theme.own === undefined ? theme.preset : ownValue({ own: theme.own }),
      };
    }
    case "colour": {
      const { role } = setting;
      if (setting.palette !== "colors" || !isEssentialColour(role)) return undefined;
      return {
        kind: "themeColor",
        ...common,
        // The page colours only. Reversed sections' colours are Theme Studio's to check and change
        // (2.3b): the tab changes only their brand colours' hue (#200), and many presets have a
        // pair there below AA already (#312).
        warnings: contrastWarnings(context.issues, "colors", role, advanced),
        code: advanced,
        suggestion: suggestedShade(theme, role),
        value: theme.colors[role],
      };
    }
    case "pairing": {
      const pairing = pairingOf(theme.fonts);
      const about = pairing === undefined ? t("theme.fonts.ownAbout") : pairingAbout(pairing.id);
      return {
        kind: "select",
        ...common,
        ...(about === undefined ? {} : { help: about, helpAmong: pairingLines() }),
        options: [
          ...FONT_PAIRINGS.map((each) => ({ label: pairingName(each.id), value: each.id })),
          ...(pairing === undefined ? [{ label: t("theme.fonts.own"), value: OWN_PAIRING }] : []),
        ],
        value: pairing?.id ?? OWN_PAIRING,
      };
    }
    case "font":
      return {
        kind: "font",
        ...common,
        // The accent (3.22): what an element or a title set to Accent takes, nothing else.
        ...(setting.role === "accent" ? { help: t("theme.fonts.accentHelp") } : {}),
        value: theme.fonts[setting.role],
      };
    case "textScale": {
      // "Your own" once sized style by style.
      const scale = textScaleOf(theme);
      return {
        kind: "select",
        ...common,
        options: [
          ...optionsOf("theme.textScale.", TEXT_SCALES),
          ...(scale === undefined ? [{ label: t("theme.textScale.own"), value: OWN_SCALE }] : []),
        ],
        value: scale ?? OWN_SCALE,
      };
    }
    case "textStep":
      if (setting.part !== "size") return undefined;
      return {
        kind: "select",
        ...common,
        options: TEXT_SIZES.map((size) => ({
          label: t("theme.textSize.option", { px: TEXT_PX[size] }),
          value: size,
        })),
        value: theme.typeScale[setting.style].size,
      };
    case "choice":
    case "toggle": {
      const help = tokenHelp(setting);
      const token = { ...common, ...(help === undefined ? {} : { help }) };
      const value = tokenValue(theme, setting);
      return setting.kind === "toggle"
        ? { kind: "toggle", ...token, value }
        : {
            kind: "select",
            ...token,
            options: tokenOptions(setting),
            value,
          };
    }
    default:
      return undefined;
  }
}

/**
 * The Theme tab's fields for `theme`, in its groups. Its theme list has the person's own themes
 * first (`own`, 2.23), then the built-in ones. Simple mode shows no codes (LF-16): each colour
 * without its hex code, and one text size for the site, not a size for each style.
 */
export function themeTabFields(
  theme: ThemeTokens,
  own: readonly OwnTheme[],
  advanced: boolean,
): EditPanelField[] {
  const context = { theme, own, advanced, issues: contrastIssues(theme) };
  return themeTabSettings(advanced).flatMap((setting) => themeTabField(setting, context) ?? []);
}

/** What a change in the Theme tab is made through. */
export type ThemeTabChange = {
  readonly session: EditorSession;
  readonly asks: ThemeAsks;
  /** The person's own themes, as the theme list offers them. */
  readonly own: readonly OwnTheme[];
};

/**
 * Makes the Theme tab's change of field `name` to `value`, through the setting it is for: one step
 * for each, as its setter says. A value the setting doesn't take changes nothing.
 */
export function applyThemeTabChange(
  name: string,
  value: unknown,
  { session, asks, own }: ThemeTabChange,
): void {
  const setting = themeTabSettingOf(name);
  switch (setting?.kind) {
    case "theme": {
      const chosen = own.find((each) => ownValue(each) === value) ?? themePreset(String(value));
      if (chosen !== undefined) void switchPreset(session, asks, chosen);
      return;
    }
    case "colour": {
      const { role } = setting;
      const color = oklchSchema.safeParse(value);
      if (isEssentialColour(role) && color.success) {
        void followThemeChange(session, setColor(session, asks, role, color.data));
      }
      return;
    }
    case "pairing": {
      const pairing = FONT_PAIRINGS.find((each) => each.id === value);
      if (pairing !== undefined) void setPairing(session, asks, pairing);
      return;
    }
    case "font": {
      const font = fontRefSchema.safeParse(value);
      if (font.success) void setFont(session, asks, setting.role, font.data);
      return;
    }
    case "textScale": {
      const scale = TEXT_SCALES.find((each) => each === value);
      if (scale !== undefined) void setTextScale(session, asks, scale);
      return;
    }
    case "textStep": {
      const size = TEXT_SIZES.find((each) => each === value);
      if (size !== undefined) void setTextSize(session, asks, setting.style, size);
      return;
    }
    case "choice":
      if (setting.values.includes(String(value))) void setToken(session, asks, setting, value);
      return;
    case "toggle":
      if (typeof value === "boolean") void setToken(session, asks, setting, value);
      return;
    default:
      return;
  }
}
