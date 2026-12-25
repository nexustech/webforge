import type { ComponentMessageKey } from "@webforge/i18n/components";
import {
  COLOR_ROLES,
  type ColorRole,
  DEFAULT_THEME,
  TEXT_SIZES,
  TEXT_STYLES,
  type TextStyle,
  type ThemeTokens,
  themeTokensSchema,
} from "@webforge/model";
import { z } from "zod";
import { FONT_PAIRINGS } from "./fonts/catalogue.js";
import { themePreset } from "./presets.js";

/**
 * One description of every setting a theme has (5.57, TS-17): what it is, where it is in the theme,
 * its values, its group, whether it's one of the essentials and whether it's the site's choice
 * rather than the look's. The Theme tab and Theme Studio draw from it, and what an AI is told of the
 * theme reads it (#2113), so a setting is described once, not once per place it shows. Structure
 * only: its words are the renderer's (`theme.token.*`, `theme.group.*`), and an AI's are the command
 * layer's.
 */

/**
 * Each colour role's name, by its key (the words are the renderer's): the glossary's Brand, Accent,
 * Second accent, Surface and Text, the surfaces after them, and each colour's text, as Theme
 * Studio's palette rows show them.
 */
export const COLOUR_ROLE_KEYS: Readonly<Record<ColorRole, ComponentMessageKey>> = {
  "base-100": "colour.role.surface",
  "base-200": "theme.role.surface2",
  "base-300": "theme.role.surface3",
  "base-content": "colour.role.text",
  primary: "colour.role.brand",
  "primary-content": "theme.role.onBrand",
  secondary: "colour.role.accent",
  "secondary-content": "theme.role.onAccent",
  accent: "colour.role.secondAccent",
  "accent-content": "theme.role.onSecondAccent",
  neutral: "theme.role.neutral",
  "neutral-content": "theme.role.onNeutral",
  info: "theme.role.info",
  "info-content": "theme.role.onInfo",
  success: "theme.role.success",
  "success-content": "theme.role.onSuccess",
  warning: "theme.role.warning",
  "warning-content": "theme.role.onWarning",
  error: "theme.role.error",
  "error-content": "theme.role.onError",
};

/** The colours the Theme tab shows as it opens, by the glossary's names (23 Oct 2026). */
export const ESSENTIAL_COLOURS = [
  "primary",
  "secondary",
  "accent",
  "base-100",
  "base-content",
] as const satisfies readonly ColorRole[];

/** One of {@link ESSENTIAL_COLOURS}. */
export type EssentialColour = (typeof ESSENTIAL_COLOURS)[number];

/** Whether `role` is one of {@link ESSENTIAL_COLOURS}. */
export function isEssentialColour(role: ColorRole): role is EssentialColour {
  return (ESSENTIAL_COLOURS as readonly ColorRole[]).includes(role);
}

/** The theme's fonts, by what each is for (3.22 adds the accent). */
export const FONT_ROLES = [
  "heading",
  "body",
  "accent",
] as const satisfies readonly (keyof ThemeTokens["fonts"])[];

/** One of {@link FONT_ROLES}. */
export type FontRole = (typeof FONT_ROLES)[number];

/** The weights a text style takes, lightest first: the type scale's 300 to 800, by hundreds. */
export const WEIGHTS = [300, 400, 500, 600, 700, 800] as const;

/** The line heights a text style takes. */
export const LEADINGS = ["tight", "normal", "relaxed"] as const;

/** The parts of a text style, in the order Theme Studio's table has them. */
export const TEXT_PARTS = ["size", "weight", "leading"] as const;

/** One of {@link TEXT_PARTS}. */
type TextPart = (typeof TEXT_PARTS)[number];

/**
 * The one Text size's choices (LF-16): the theme's own, as its preset has them, or every style one size
 * smaller or larger.
 */
export const TEXT_SCALES = ["smaller", "standard", "larger"] as const;

/** One of {@link TEXT_SCALES}. */
export type TextScale = (typeof TEXT_SCALES)[number];

/** What every setting says. */
type Described = {
  /** Its name, the dotted path of what it sets where it sets one: `colors.primary`, `spacing`. */
  readonly id: string;
  /** The id of the group it is shown in: one of {@link THEME_SETTING_GROUPS}. */
  readonly group: string;
  /** The paths in the theme it sets: the pairing sets the heading's and body's fonts. */
  readonly covers: readonly string[];
  /**
   * One of the essentials: in a group that starts open in the Theme tab (TS-20), so what a person
   * sees before opening any. Never set by hand: it follows from {@link FOLDED_GROUPS}.
   */
  readonly essential: boolean;
  /** The site's choice, not the look's: a theme taken keeps it (5.44). */
  readonly siteWide: boolean;
};

/** A theme token with a fixed list of values, or on or off: `buttons.style`, `effects.noise`. */
export type TokenSetting = Described &
  (
    | { readonly kind: "choice"; readonly path: TokenPath; readonly values: readonly string[] }
    | { readonly kind: "toggle"; readonly path: TokenPath }
  );

/** Where a token is in the theme: `["spacing"]`, `["buttons", "style"]`. */
type TokenPath = readonly [string] | readonly [string, string];

/** One of the theme's settings, by its kind. */
export type ThemeSetting =
  | TokenSetting
  | (Described &
      (
        | { readonly kind: "theme" }
        | {
            readonly kind: "colour";
            /** The page's colours or reversed sections'. */
            readonly palette: "colors" | "inverse";
            readonly role: ColorRole;
          }
        | { readonly kind: "ownColours" }
        | { readonly kind: "pairing"; readonly values: readonly string[] }
        | { readonly kind: "font"; readonly role: FontRole }
        | { readonly kind: "textScale"; readonly values: typeof TEXT_SCALES }
        | {
            readonly kind: "textStep";
            readonly style: TextStyle;
            readonly part: TextPart;
            readonly values: readonly (string | number)[];
          }
      ));

/** A setting as it's described below, before `essential` is read from its group. */
type Undecided<Setting> = Setting extends unknown ? Omit<Setting, "essential"> : never;

/** The group with all the page's colours: the five essential ones are shown there again, with codes. */
export const EVERY_COLOUR = "everyColour";

/** The group with the colours an image suggests: a way to set the brand colours, with no setting. */
export const IMAGE_COLOURS = "imageColours";

/**
 * The groups that start folded in the Theme tab, the same in Simple and Advanced mode (TS-20):
 * codes, sizes in px and what few people change, one step away. Every other group starts open.
 */
const FOLDED_GROUPS: ReadonlySet<string> = new Set([
  IMAGE_COLOURS,
  "ownColours",
  EVERY_COLOUR,
  "reversed",
  "textEach",
  "textWeight",
  "links",
  "border",
  "effects",
]);

/**
 * Keys of the theme that are no setting, each with why: tested against the schema, so a key added
 * there is either described or named here.
 */
export const LEFT_OUT: Readonly<Record<string, string>> = {
  scheme: "Goes with the theme: switched with it, with no row of its own.",
  looks:
    "Each kind's look: set by its component's fields in Theme Studio's Components tab, not here.",
  own: "The theme's name in My themes, not part of its look.",
};

/**
 * Keys of the theme drawn their own way, not as a token's row: the preset (switched as a whole), the
 * colours, the fonts and the type scale; and those that are no setting ({@link LEFT_OUT}).
 */
const NOT_TOKENS = new Set<string>([
  "preset",
  "colors",
  "inverse",
  "ownColors",
  "fonts",
  "typeScale",
  ...Object.keys(LEFT_OUT),
]);

/**
 * The token groups in the order they show, the most visible first; a group the schema gains follows
 * them, in the schema's order. Animations first, after the colours and fonts: one click for the
 * whole site's movement (MO-1, 5.46).
 */
const TOKEN_GROUP_ORDER = [
  "animations",
  "headings",
  "buttons",
  "links",
  "radius",
  "images",
  "cards",
  "sections",
  "spacing",
  "shadow",
  "border",
  "effects",
];

/** Tokens that are the site's choice, not the look's: a theme taken keeps the site's (5.44). */
const SITE_WIDE = new Set<string>(["animations"]);

/**
 * The values a token's schema allows: an enum's, or `toggle` for a boolean. An optional one's are
 * what it holds when set (the site's Animations, 5.46); a lenient one's (links' "never", #427),
 * what it becomes. Anything else is no token.
 */
function valuesOf(schema: z.core.$ZodType): readonly string[] | "toggle" | undefined {
  if (schema instanceof z.ZodEnum) return schema.options.map(String);
  if (schema instanceof z.ZodBoolean) return "toggle";
  if (schema instanceof z.ZodOptional) return valuesOf(schema.unwrap());
  if (schema instanceof z.ZodPipe) return valuesOf(schema.out);
  return undefined;
}

/** A token's setting at `path` in `group`, if its schema has values. */
function tokenSetting(path: TokenPath, schema: z.core.$ZodType): Undecided<TokenSetting>[] {
  const values = valuesOf(schema);
  if (values === undefined) return [];
  const [group] = path;
  const id = path.join(".");
  const common = { id, group, covers: [id], siteWide: SITE_WIDE.has(group) };
  return [
    values === "toggle"
      ? { ...common, kind: "toggle", path }
      : { ...common, kind: "choice", path, values },
  ];
}

const rank = (group: string) => {
  const index = TOKEN_GROUP_ORDER.indexOf(group);
  return index === -1 ? TOKEN_GROUP_ORDER.length : index;
};

/**
 * The theme's tokens, read from the model's schema (2.3a, PH2-15): a token added there gets its
 * setting once it has its words. By group in {@link TOKEN_GROUP_ORDER}; a group's in the schema's
 * order.
 */
const TOKENS: readonly Undecided<TokenSetting>[] = Object.entries(themeTokensSchema.shape)
  .filter(([key]) => !NOT_TOKENS.has(key))
  .flatMap(([key, schema]) => {
    const own = tokenSetting([key], schema);
    if (own.length > 0 || !(schema instanceof z.ZodObject)) return own;
    return Object.entries(schema.shape).flatMap(([inner, innerSchema]) =>
      tokenSetting([key, inner], innerSchema),
    );
  })
  // A stable sort: a group's tokens keep the schema's order.
  .sort((a, b) => rank(a.group) - rank(b.group));

/** `role`'s setting in `palette`, in `group`. */
const colour = (
  palette: "colors" | "inverse",
  role: ColorRole,
  group: string,
): Undecided<ThemeSetting> => ({
  id: `${palette}.${role}`,
  group,
  kind: "colour",
  palette,
  role,
  covers: [`${palette}.${role}`],
  siteWide: false,
});

/** The page's essential colours, the person's own, the page's others, then reversed sections'. */
const COLOURS: readonly Undecided<ThemeSetting>[] = [
  ...ESSENTIAL_COLOURS.map((role) => colour("colors", role, "colors")),
  {
    id: "ownColors",
    group: "ownColours",
    kind: "ownColours",
    covers: ["ownColors"],
    siteWide: false,
  },
  ...COLOR_ROLES.filter((role) => !isEssentialColour(role)).map((role) =>
    colour("colors", role, EVERY_COLOUR),
  ),
  ...COLOR_ROLES.map((role) => colour("inverse", role, "reversed")),
];

/** The values each part of a text style takes. */
const PART_VALUES: Readonly<Record<TextPart, readonly (string | number)[]>> = {
  size: TEXT_SIZES,
  weight: WEIGHTS,
  leading: LEADINGS,
};

/** `part` of `style` in the type scale, in `group`. */
const textStep = (style: TextStyle, part: TextPart, group: string): Undecided<ThemeSetting> => ({
  id: `typeScale.${style}.${part}`,
  group,
  kind: "textStep",
  style,
  part,
  values: PART_VALUES[part],
  covers: [`typeScale.${style}.${part}`],
  siteWide: false,
});

/** The settings, each before `essential` is read from its group. */
const SETTINGS: readonly Undecided<ThemeSetting>[] = [
  { id: "preset", group: "preset", kind: "theme", covers: ["preset"], siteWide: false },
  ...COLOURS,
  {
    id: "fonts.pairing",
    group: "fonts",
    kind: "pairing",
    values: FONT_PAIRINGS.map((pairing) => pairing.id),
    covers: ["fonts.heading", "fonts.body"],
    siteWide: false,
  },
  ...FONT_ROLES.map(
    (role): Undecided<ThemeSetting> => ({
      id: `fonts.${role}`,
      group: "fonts",
      kind: "font",
      role,
      covers: [`fonts.${role}`],
      siteWide: false,
    }),
  ),
  // The one Text size (LF-16), which sets every style's size.
  {
    id: "textScale",
    group: "textSizes",
    kind: "textScale",
    values: TEXT_SCALES,
    covers: TEXT_STYLES.map((style) => `typeScale.${style}.size`),
    siteWide: false,
  },
  ...TEXT_STYLES.map((style) => textStep(style, "size", "textEach")),
  ...TEXT_STYLES.flatMap((style) => [
    textStep(style, "weight", "textWeight"),
    textStep(style, "leading", "textWeight"),
  ]),
  ...TOKENS,
];

/**
 * Every setting of the theme, in the order the Theme tab shows them: the theme, its colours, its
 * fonts, its text, then its tokens by group.
 */
export const THEME_SETTINGS: readonly ThemeSetting[] = SETTINGS.map((setting) => ({
  ...setting,
  essential: !FOLDED_GROUPS.has(setting.group),
}));

/** A group of the theme's settings, and whether it starts folded in the Theme tab (TS-20). */
export type ThemeSettingGroup = { readonly id: string; readonly folded: boolean };

/**
 * The groups, in the order they show: the theme's own, then the tokens'. Colours from an image,
 * which hold no setting, follow the colours they set.
 */
export const THEME_SETTING_GROUPS: readonly ThemeSettingGroup[] = [
  ...new Set(
    THEME_SETTINGS.flatMap(({ group }) => (group === "colors" ? [group, IMAGE_COLOURS] : [group])),
  ),
].map((id) => ({ id, folded: FOLDED_GROUPS.has(id) }));

/**
 * The key of `setting`'s name, as its row shows it (5.57): the words are the renderer's (`t()` of
 * it) and help-check's, never this package's. A token's is `theme.token.<id>`, which its words test
 * holds to a message.
 */
export function settingLabelKey(setting: ThemeSetting): string {
  switch (setting.kind) {
    case "theme":
      return "theme.preset.label";
    case "colour":
      return COLOUR_ROLE_KEYS[setting.role];
    case "ownColours":
      return "theme.studio.own.title";
    case "pairing":
      return "theme.fonts.pairing";
    case "font":
      return `theme.fonts.${setting.role}`;
    case "textScale":
      return "theme.textScale";
    case "textStep":
      return `theme.textStyle.${setting.style}`;
    case "choice":
    case "toggle":
      return `theme.token.${setting.id}`;
  }
}

/** Whether `setting` is a token's: a choice or a toggle. */
export const isTokenSetting = (setting: ThemeSetting): setting is TokenSetting =>
  setting.kind === "choice" || setting.kind === "toggle";

/** The value at `path` in `theme`, as stored: undefined where it has none. */
function valueAt(theme: ThemeTokens, [key, inner]: TokenPath): unknown {
  const value: unknown = (theme as Readonly<Record<string, unknown>>)[key];
  if (inner === undefined) return value;
  return typeof value === "object" && value !== null
    ? (value as Readonly<Record<string, unknown>>)[inner]
    : undefined;
}

/**
 * The value of `setting`'s token in `theme`. An optional token the theme doesn't set reads as its
 * first value, which is what it means: Animations absent is Off (5.44).
 */
export function tokenValue(theme: ThemeTokens, setting: TokenSetting): unknown {
  const value = valueAt(theme, setting.path);
  return value === undefined && setting.kind === "choice" ? setting.values[0] : value;
}

/** Sets `setting`'s token to `value` in `theme`, a draft being changed. */
export function setTokenValue(theme: ThemeTokens, setting: TokenSetting, value: unknown): void {
  const [key, inner] = setting.path;
  const tokens = theme as Record<string, unknown>;
  if (inner === undefined) {
    tokens[key] = value;
    return;
  }
  const group = tokens[key];
  if (typeof group === "object" && group !== null) {
    (group as Record<string, unknown>)[inner] = value;
  }
}

/**
 * Gives `theme`, a draft being changed, `setting`'s token as `from` stores it: none where `from`
 * has none, so an optional one it never set stays unset ({@link tokenValue} would read its first).
 */
export function keepTokenValue(theme: ThemeTokens, from: ThemeTokens, setting: TokenSetting): void {
  const value = valueAt(from, setting.path);
  if (value !== undefined) {
    setTokenValue(theme, setting, value);
    return;
  }
  const [key, inner] = setting.path;
  const holder = inner === undefined ? theme : valueAt(theme, [key]);
  if (typeof holder === "object" && holder !== null) Reflect.deleteProperty(holder, inner ?? key);
}

/** How many sizes each style moves at each of {@link TEXT_SCALES}. */
const SCALE_STEP: Readonly<Record<TextScale, number>> = { smaller: -1, standard: 0, larger: 1 };

/**
 * The size of each of `theme`'s text styles at `scale`: its preset's, a size smaller or larger
 * (the smallest and largest stay). A theme from a preset this app doesn't list (a newer version's)
 * has the default theme's.
 */
export function textScaleSizes(
  theme: ThemeTokens,
  scale: TextScale,
): Readonly<Record<TextStyle, (typeof TEXT_SIZES)[number]>> {
  const standard = (themePreset(theme.preset) ?? DEFAULT_THEME).typeScale;
  const sizes = {} as Record<TextStyle, (typeof TEXT_SIZES)[number]>;
  for (const style of TEXT_STYLES) {
    const at = TEXT_SIZES.indexOf(standard[style].size) + SCALE_STEP[scale];
    sizes[style] =
      TEXT_SIZES[Math.min(Math.max(at, 0), TEXT_SIZES.length - 1)] ?? standard[style].size;
  }
  return sizes;
}

/** Which of {@link TEXT_SCALES} `theme`'s text sizes are, if they are one: none once sized one by one. */
export function textScaleOf(theme: ThemeTokens): TextScale | undefined {
  return TEXT_SCALES.find((scale) => {
    const sizes = textScaleSizes(theme, scale);
    return TEXT_STYLES.every((style) => theme.typeScale[style].size === sizes[style]);
  });
}
