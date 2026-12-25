import type { EditPanelField } from "@webforge/editor-ui";
import { optionsOf, t } from "@webforge/i18n/components";
import {
  type ColorRole,
  fontRefSchema,
  type Oklch,
  oklchSchema,
  TEXT_SIZES,
  type ThemeTokens,
} from "@webforge/model";
import {
  type ContrastIssue,
  contrastIssues,
  EVERY_COLOUR,
  FONT_PAIRINGS,
  isEssentialColour,
  looksAsBuiltIn,
  pairingOf,
  readableShade,
  TEXT_PX,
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
import { groupLabel, settingLabel, tokenHelp, tokenOptions } from "./theme-controls.js";
import {
  setColor,
  setFont,
  setPairing,
  setPaletteColor,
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

/** The Text size value of sizes set one by one. */
const OWN_SCALE = "own";

/** Whether the tab draws `setting`. */
const isDrawn = (setting: ThemeSetting): boolean => {
  switch (setting.kind) {
    // Reversed sections' colours and the person's own are Theme Studio's.
    case "colour":
      return setting.palette === "colors";
    case "ownColours":
      return false;
    // A size for each kind of text; its weight and line height are Theme Studio's.
    case "textStep":
      return setting.part === "size";
    default:
      return true;
  }
};

/** One row of the Theme tab: the setting it's for, its field's name and the group it's in. */
type TabRow = { readonly setting: ThemeSetting; readonly name: string; readonly group: string };

/** Each drawn setting's own row. */
const OWN_ROWS: readonly TabRow[] = THEME_SETTINGS.filter(isDrawn).map((setting) => ({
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
]);

const rowOf = (name: string) => THEME_TAB_ROWS.find((row) => row.name === name);

/** The setting the Theme tab's field `name` is for. */
export const themeTabSettingOf = (name: string): ThemeSetting | undefined => rowOf(name)?.setting;

/** The group the Theme tab's field `name` is in. */
export const themeTabGroupOf = (name: string): string | undefined => rowOf(name)?.group;

/** The groups that start folded. */
const FOLDED: ReadonlySet<string> = new Set(
  THEME_SETTING_GROUPS.filter((group) => group.folded).map(({ id }) => id),
);

/** The theme list's value of one of the person's own themes (2.23): `own:<id>`. */
const ownValue = (theme: Pick<OwnTheme, "own">) => `own:${theme.own.id}`;

/** A shade that reads, and its button's words. */
type SuggestedShade = { readonly value: Oklch; readonly label: string };

/** Each theme's suggested shades, by role: kept while the theme is, as finding one tries many. */
const shades = new WeakMap<ThemeTokens, Map<ColorRole, SuggestedShade | undefined>>();

/**
 * A shade of `role` that reads with every colour it's used with, where it doesn't (#1174). Worked
 * out once for a theme, which is never changed in place: the fields are made anew at each draw.
 */
export function suggestedShade(theme: ThemeTokens, role: ColorRole): SuggestedShade | undefined {
  const known = shades.get(theme) ?? new Map<ColorRole, SuggestedShade | undefined>();
  shades.set(theme, known);
  if (known.has(role)) return known.get(role);
  const shade = readableShade(theme, role);
  const darker = shade !== undefined && shade.l < theme.colors[role].l;
  const suggested =
    shade === undefined
      ? undefined
      : { value: shade, label: t(darker ? "theme.contrast.darker" : "theme.contrast.lighter") };
  known.set(role, suggested);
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

/** A row's field in the Theme tab, or none for a kind the tab doesn't draw. */
function themeTabField(
  { setting, name, group }: TabRow,
  context: FieldContext,
): EditPanelField | undefined {
  const { theme } = context;
  const folded = FOLDED.has(group);
  const common = {
    name,
    group: "content" as const,
    optionGroup: { id: group, label: groupLabel(group) },
    label: settingLabel(setting),
    // A folded group's rows are found by its name too: "every colour".
    ...(folded ? { alsoCalled: groupLabel(group).toLocaleLowerCase() } : {}),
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
      return {
        kind: "themeColor",
        ...common,
        // The page colours only. Reversed sections' colours are Theme Studio's to check and change
        // (2.3b): the tab changes only their brand colours' hue (#200), and many presets have a
        // pair there below AA already (#312).
        // Codes and ratios a step away, in a folded group; words alone in the open rows (TS-20).
        warnings: contrastWarnings(context.issues, setting.palette, role, folded),
        code: folded,
        suggestion: () => suggestedShade(theme, role),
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
 * The Theme tab's fields for `theme`, in its groups: the same in Simple and Advanced mode, codes and
 * sizes in groups that start folded (TS-20). Its theme list has the person's own themes first
 * (`own`, 2.23), then the built-in ones.
 */
export function themeTabFields(theme: ThemeTokens, own: readonly OwnTheme[]): EditPanelField[] {
  const context = { theme, own, issues: contrastIssues(theme) };
  return THEME_TAB_ROWS.flatMap((row) => themeTabField(row, context) ?? []);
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
      if (!color.success) return;
      void followThemeChange(
        session,
        isEssentialColour(role)
          ? setColor(session, asks, role, color.data)
          : setPaletteColor(session, asks, setting.palette, role, color.data),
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
