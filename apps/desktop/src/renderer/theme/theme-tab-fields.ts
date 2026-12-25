import type { EditPanelField } from "@webforge/editor-ui";
import { type ComponentMessageKey, optionsOf, t } from "@webforge/i18n/components";
import {
  type ColorRole,
  fontRefSchema,
  type Oklch,
  oklchSchema,
  type ThemeTokens,
} from "@webforge/model";
import {
  type ContrastIssue,
  contrastIssues,
  EVERY_COLOUR,
  FONT_PAIRINGS,
  IMAGE_COLOURS,
  looksAsBuiltIn,
  pairingOf,
  readableShade,
  shownColors,
  TEXT_SCALES,
  THEME_PRESETS,
  THEME_SETTING_GROUPS,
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
import {
  groupLabel,
  settingLabel,
  textPartOptions,
  textStepChange,
  tokenHelp,
  tokenOptions,
} from "./theme-controls.js";
import {
  setFont,
  setPairing,
  setPaletteColor,
  setTextScale,
  setTextStep,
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

/** The Text size value of sizes set one by one. */
const OWN_SCALE = "own";

/** A row of a setting: which, its field's name and the group it's in. */
type SettingRow = { readonly setting: ThemeSetting; readonly name: string; readonly group: string };

/**
 * One row of the Theme tab: a setting's, or a tool's, which sets the theme's colours but holds no
 * setting of its own (5.60).
 */
type TabRow =
  | SettingRow
  | { readonly tool: ComponentMessageKey; readonly name: string; readonly group: string };

/**
 * The tools' rows, each with its name in words, which the search finds it by: colours from an image,
 * in a group of its own, and those outside the theme, under the person's own.
 */
const TOOL_ROWS = [
  { tool: "theme.image.title", name: "imageColours", group: IMAGE_COLOURS },
  { tool: "theme.studio.oneOff.title", name: "oneOffColours", group: "ownColours" },
] as const satisfies readonly TabRow[];

/** A tool's field. */
export type ThemeTool = (typeof TOOL_ROWS)[number]["name"];

/** The field of the person's own colours, drawn as a tool is (`ThemeColourTools.tsx`). */
export const OWN_COLOURS_FIELD = "ownColors";

/** Each setting's own row: the tab has them all (TS-23). */
const OWN_ROWS: readonly SettingRow[] = THEME_SETTINGS.map((setting) => ({
  setting,
  name: themeFieldName(setting),
  group: setting.group,
}));

/**
 * The open colours' second rows, in *Every colour* with the rest, where they show their codes
 * (TS-20): another row of the same setting, under a name of its own.
 */
const SECOND_ROWS: readonly TabRow[] = OWN_ROWS.flatMap(({ setting }) =>
  setting.kind === "colour" && setting.essential
    ? [{ setting, name: `${EVERY_COLOUR}.${setting.role}`, group: EVERY_COLOUR }]
    : [],
);

/** The tab's rows by group, in the order they show: the same in Simple and Advanced mode. */
export const THEME_TAB_ROWS: readonly TabRow[] = THEME_SETTING_GROUPS.flatMap(({ id }) => [
  ...SECOND_ROWS.filter(({ group }) => group === id),
  ...OWN_ROWS.filter(({ group }) => group === id),
  ...TOOL_ROWS.filter(({ group }) => group === id),
]);

const rowOf = (name: string) => THEME_TAB_ROWS.find((row) => row.name === name);

/** The setting the Theme tab's field `name` is for. */
export function themeTabSettingOf(name: string): ThemeSetting | undefined {
  const row = rowOf(name);
  return row !== undefined && "setting" in row ? row.setting : undefined;
}

/** The group the Theme tab's field `name` is in. */
export const themeTabGroupOf = (name: string): string | undefined => rowOf(name)?.group;

/** The groups that start folded. */
export const FOLDED: ReadonlySet<string> = new Set(
  THEME_SETTING_GROUPS.filter((group) => group.folded).map(({ id }) => id),
);

/** The theme list's value of one of the person's own themes (2.23): `own:<id>`. */
const ownValue = (theme: Pick<OwnTheme, "own">) => `own:${theme.own.id}`;

/** A shade that reads, and its button's words. */
type SuggestedShade = { readonly value: Oklch; readonly label: string };

/** Each theme's suggested shades, by colour: kept while the theme is, as finding one tries many. */
const shades = new WeakMap<ThemeTokens, Map<string, SuggestedShade | undefined>>();

/**
 * A shade of `palette`'s colour `role` that reads with every colour it's used with there, where it
 * doesn't (#1174). Worked out once for a theme, which is never changed in place: the fields are made anew at each draw.
 */
export function suggestedShade(
  theme: ThemeTokens,
  palette: "colors" | "inverse",
  role: ColorRole,
): SuggestedShade | undefined {
  const known = shades.get(theme) ?? new Map<string, SuggestedShade | undefined>();
  shades.set(theme, known);
  const key = `${palette}.${role}`;
  if (known.has(key)) return known.get(key);
  const shade = readableShade(theme, role, palette);
  const darker = shade !== undefined && shade.l < shownColors(theme, palette)[role].l;
  const suggested =
    shade === undefined
      ? undefined
      : { value: shade, label: t(darker ? "theme.contrast.darker" : "theme.contrast.lighter") };
  known.set(key, suggested);
  return suggested;
}

/** What a field is drawn from: the theme, the person's own themes and the theme's contrast. */
type FieldContext = {
  readonly theme: ThemeTokens;
  readonly own: readonly OwnTheme[];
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

/** A row's field in the Theme tab. */
function themeTabField(row: TabRow, context: FieldContext): EditPanelField {
  const { theme } = context;
  const { name, group } = row;
  const folded = FOLDED.has(group);
  const base = {
    name,
    group: "content" as const,
    optionGroup: { id: group, label: groupLabel(group) },
    // The search finds a group's rows by its name too: "every colour".
    alsoCalled: groupLabel(group).toLocaleLowerCase(),
  };
  if ("tool" in row) return { kind: "block", ...base, label: t(row.tool), value: undefined };
  const { setting } = row;
  const common = { ...base, label: settingLabel(setting) };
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
      return {
        kind: "themeColor",
        ...common,
        // Codes and ratios a step away, in a folded group; words alone in the open rows (TS-20).
        warnings: contrastWarnings(context.issues, setting.palette, role, folded),
        code: folded,
        suggestion: () => suggestedShade(theme, setting.palette, role),
        value: shownColors(theme, setting.palette)[role],
      };
    }
    case "ownColours":
      // No warning for its group's heading: the list says which are hard to read as text, which is
      // worth knowing and not wrong, as a colour kept for backgrounds is, and Site Check has none.
      return { kind: "block", ...common, value: undefined };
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
      return {
        kind: "select",
        ...common,
        // "Heading 1 weight": a group's rows are told apart (UI rules §8.3).
        ...(setting.part === "size"
          ? {}
          : { label: t(`theme.textPart.${setting.part}`, { style: common.label }) }),
        options: textPartOptions(setting),
        value: String(theme.typeScale[setting.style][setting.part]),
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
  }
}

/**
 * The Theme tab's fields for `theme`, in its groups: the same in Simple and Advanced mode, codes and
 * sizes in groups that start folded (TS-20). Its theme list has the person's own themes first
 * (`own`, 2.23), then the built-in ones.
 */
export function themeTabFields(theme: ThemeTokens, own: readonly OwnTheme[]): EditPanelField[] {
  const context = { theme, own, issues: contrastIssues(theme) };
  return THEME_TAB_ROWS.map((row) => themeTabField(row, context));
}

/** The fonts' settings and the size of all the text, which Theme Studio draws as the tab does. */
export type FontSetting = Extract<
  ThemeSetting,
  { readonly kind: "pairing" | "font" | "textScale" }
>;

/** Whether `setting` is a {@link FontSetting}. */
export const isFontSetting = (setting: ThemeSetting): setting is FontSetting =>
  setting.kind === "pairing" || setting.kind === "font" || setting.kind === "textScale";

/** `setting`'s field as the Theme tab has it, for Theme Studio's rows of the same (5.60). */
export const fontSettingField = (setting: FontSetting, theme: ThemeTokens): EditPanelField =>
  themeTabField(
    { setting, name: themeFieldName(setting), group: setting.group },
    { theme, own: [], issues: [] },
  );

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
export function applyThemeTabChange(name: string, value: unknown, change: ThemeTabChange): void {
  const setting = themeTabSettingOf(name);
  if (setting !== undefined) applySettingChange(setting, value, change);
}

/** Makes the change of `setting` to `value`, from the Theme tab or Theme Studio. */
export function applySettingChange(
  setting: ThemeSetting,
  value: unknown,
  { session, asks, own }: ThemeTabChange,
): void {
  switch (setting.kind) {
    case "theme": {
      const chosen = own.find((each) => ownValue(each) === value) ?? themePreset(String(value));
      if (chosen !== undefined) void switchPreset(session, asks, chosen);
      return;
    }
    case "colour": {
      const { role } = setting;
      const color = oklchSchema.safeParse(value);
      if (!color.success) return;
      void followThemeChange(
        session,
        setPaletteColor(session, asks, setting.palette, role, color.data),
      );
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
      const change = textStepChange(setting.part, value);
      if (change !== undefined) void setTextStep(session, asks, setting.style, change);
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
