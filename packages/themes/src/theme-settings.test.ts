import { isComponentMessageKey } from "@webforge/i18n/components";
import {
  COLOR_ROLES,
  copyTheme,
  DEFAULT_THEME,
  fontRefSchema,
  oklchSchema,
  TEXT_SIZES,
  TEXT_STYLES,
  themeTokensSchema,
} from "@webforge/model";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { FONT_PAIRINGS } from "./fonts/catalogue.js";
import { themePreset } from "./presets.js";
import {
  COLOUR_ROLE_KEYS,
  ESSENTIAL_COLOURS,
  isTokenSetting,
  LEADINGS,
  LEFT_OUT,
  setTokenValue,
  settingLabelKey,
  THEME_SETTING_GROUPS,
  THEME_SETTINGS,
  type ThemeSetting,
  type TokenSetting,
  textScaleOf,
  textScaleSizes,
  tokenValue,
  WEIGHTS,
} from "./theme-settings.js";

const TOKEN_IDS = [
  // The site's movement first, after the colours and fonts (5.46).
  "animations",
  "headings.case",
  "headings.tracking",
  "buttons.shape",
  "buttons.size",
  "buttons.style",
  "links.underline",
  "radius.box",
  "radius.field",
  "radius.selector",
  "images.corners",
  "cards.style",
  "sections.rhythm",
  "spacing",
  "shadow",
  "border",
  "effects.depth",
  "effects.noise",
];

const token = (id: string): TokenSetting => {
  const found = THEME_SETTINGS.find((setting) => setting.id === id);
  if (found === undefined || !isTokenSetting(found)) throw new Error(`no token ${id}`);
  return found;
};

/** A value's schema: stops the walk, as a colour or a font is one setting, not its parts. */
const VALUES = new Set<z.core.$ZodType>([oklchSchema, fontRefSchema]);

/** Every path a theme can hold a value at, under `path`: `colors.primary`, `typeScale.h1.size`. */
function leavesOf(path: string, schema: z.core.$ZodType): string[] {
  if (schema instanceof z.ZodOptional) return leavesOf(path, schema.unwrap());
  if (VALUES.has(schema)) return [path];
  if (schema instanceof z.ZodRecord && schema.keyType instanceof z.ZodEnum) {
    const { valueType } = schema;
    return schema.keyType.options.flatMap((key) => leavesOf(`${path}.${String(key)}`, valueType));
  }
  if (schema instanceof z.ZodObject) {
    return Object.entries(schema.shape).flatMap(([key, inner]) =>
      leavesOf(`${path}.${key}`, inner),
    );
  }
  return [path];
}

/**
 * What a description misses of the theme's schema: each path no setting covers and
 * {@link LEFT_OUT} doesn't name, and each key both describe.
 */
function gaps(settings: readonly ThemeSetting[], leftOut: Readonly<Record<string, string>>) {
  const covered = new Set(settings.flatMap((setting) => setting.covers));
  const under = (key: string, path: string) => path === key || path.startsWith(`${key}.`);
  const leaves = Object.entries(themeTokensSchema.shape).flatMap(([key, schema]) =>
    key in leftOut ? [] : leavesOf(key, schema),
  );
  return {
    missing: leaves.filter((leaf) => !covered.has(leaf)),
    both: Object.keys(leftOut).filter((key) => [...covered].some((path) => under(key, path))),
  };
}

describe("the theme's settings, described once (5.57, TS-17)", () => {
  it("lists every setting in the order the Theme tab shows them", () => {
    const otherColours = COLOR_ROLES.filter(
      (role) => !(ESSENTIAL_COLOURS as readonly string[]).includes(role),
    );
    expect(THEME_SETTINGS.map((setting) => setting.id)).toEqual([
      "preset",
      ...ESSENTIAL_COLOURS.map((role) => `colors.${role}`),
      "ownColors",
      ...otherColours.map((role) => `colors.${role}`),
      ...COLOR_ROLES.map((role) => `inverse.${role}`),
      "fonts.pairing",
      "fonts.heading",
      "fonts.body",
      "fonts.accent",
      "textScale",
      ...TEXT_STYLES.map((style) => `typeScale.${style}.size`),
      ...TEXT_STYLES.flatMap((style) => [
        `typeScale.${style}.weight`,
        `typeScale.${style}.leading`,
      ]),
      ...TOKEN_IDS,
    ]);
    expect(new Set(THEME_SETTINGS.map((setting) => setting.id)).size).toBe(THEME_SETTINGS.length);
    // The glossary's five, in the Theme tab's order.
    expect(ESSENTIAL_COLOURS).toEqual([
      "primary",
      "secondary",
      "accent",
      "base-100",
      "base-content",
    ]);
  });

  it("puts each setting in one of the groups, which follow the Theme tab's order", () => {
    const ids = THEME_SETTING_GROUPS.map((group) => group.id);
    expect(ids).toEqual([
      "preset",
      "colors",
      "imageColours",
      "ownColours",
      "everyColour",
      "reversed",
      "fonts",
      "textSizes",
      "textEach",
      "textWeight",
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
    ]);
    const groups = THEME_SETTINGS.map((setting) => ids.indexOf(setting.group));
    expect(groups).not.toContain(-1);
    expect(groups).toEqual([...groups].sort((a, b) => a - b));
  });

  it("covers every value the theme holds, or says why one is left out", () => {
    expect(gaps(THEME_SETTINGS, LEFT_OUT)).toEqual({ missing: [], both: [] });
    expect(Object.keys(LEFT_OUT)).toEqual(["scheme", "looks", "own"]);
    for (const reason of Object.values(LEFT_OUT)) expect(reason).not.toBe("");
  });

  it("fails for a value nothing covers, and for a key both described and left out", () => {
    // A setting taken out: its path is missing.
    const withoutSpacing = THEME_SETTINGS.filter((setting) => setting.id !== "spacing");
    expect(gaps(withoutSpacing, LEFT_OUT)).toEqual({ missing: ["spacing"], both: [] });
    // Simple mode's Text size covers no weight: without the rows, the weights are missing.
    const withoutSteps = THEME_SETTINGS.filter((setting) => setting.kind !== "textStep");
    expect(gaps(withoutSteps, LEFT_OUT).missing).toEqual(
      TEXT_STYLES.flatMap((style) => [`typeScale.${style}.weight`, `typeScale.${style}.leading`]),
    );
    // A key left out that a setting describes too.
    expect(gaps(THEME_SETTINGS, { ...LEFT_OUT, spacing: "A reason." })).toEqual({
      missing: [],
      both: ["spacing"],
    });
    // A key left out that is gone from the schema's leaves: taking it back in shows it.
    const { scheme: _scheme, ...noScheme } = LEFT_OUT;
    expect(gaps(THEME_SETTINGS, noScheme).missing).toEqual(["scheme"]);
  });

  it("offers each choice its schema's values", () => {
    const shape = themeTokensSchema.shape;
    expect(token("buttons.style")).toMatchObject({
      kind: "choice",
      path: ["buttons", "style"],
      values: shape.buttons.shape.style.options,
    });
    // Links read "never" from older files as "hover" (#427): offered as what it becomes.
    expect(token("links.underline")).toMatchObject({ kind: "choice", values: ["always", "hover"] });
    expect(token("effects.noise")).toMatchObject({ kind: "toggle", path: ["effects", "noise"] });
    const pairing = THEME_SETTINGS.find((setting) => setting.id === "fonts.pairing");
    expect(pairing).toMatchObject({ values: FONT_PAIRINGS.map((each) => each.id) });
    // A text style's parts: the sizes, the weights the schema allows, its line heights.
    const step = shape.typeScale.valueType.shape;
    expect(step.size.options).toEqual(TEXT_SIZES);
    expect(step.leading.options).toEqual(LEADINGS);
    expect(WEIGHTS.every((weight) => step.weight.safeParse(weight).success)).toBe(true);
    expect([250, 900].some((weight) => step.weight.safeParse(weight).success)).toBe(false);
    for (const setting of THEME_SETTINGS) {
      if (setting.kind !== "textStep") continue;
      for (const value of setting.values) {
        expect(step[setting.part].safeParse(value).success).toBe(true);
      }
    }
  });

  it("starts the groups with codes, sizes in px and what few change folded (TS-20)", () => {
    expect(THEME_SETTING_GROUPS.filter((group) => group.folded).map((group) => group.id)).toEqual([
      "imageColours",
      "ownColours",
      "everyColour",
      "reversed",
      "textEach",
      "textWeight",
      "links",
      "border",
      "effects",
    ]);
  });

  it("marks the essentials: what's in a group that starts open (5.57, TS-20)", () => {
    expect(
      THEME_SETTINGS.filter((setting) => setting.essential).map((setting) => setting.id),
    ).toEqual([
      "preset",
      ...ESSENTIAL_COLOURS.map((role) => `colors.${role}`),
      "fonts.pairing",
      "fonts.heading",
      "fonts.body",
      "fonts.accent",
      "textScale",
      ...TOKEN_IDS.filter((id) => !/^(links|border|effects)\b/.test(id)),
    ]);
  });

  it("names each setting by a key the words have, for the renderer and help-check (5.57)", () => {
    const unnamed = THEME_SETTINGS.filter(
      (setting) => !isComponentMessageKey(settingLabelKey(setting)),
    );
    expect(unnamed.map((setting) => setting.id)).toEqual([]);
    expect(settingLabelKey(token("buttons.style"))).toBe("theme.token.buttons.style");
    expect(
      THEME_SETTINGS.filter((setting) => setting.kind === "textStep").every(
        (setting) => settingLabelKey(setting) === `theme.textStyle.${setting.style}`,
      ),
    ).toBe(true);
    // A reversed colour is named as its page colour is, under Theme Studio's Reversed heading.
    const reversed = THEME_SETTINGS.find((setting) => setting.id === "inverse.primary");
    if (reversed === undefined) throw new Error("no inverse.primary");
    expect(settingLabelKey(reversed)).toBe(COLOUR_ROLE_KEYS.primary);
  });

  it("marks the site's own choices, which a theme taken keeps (5.44)", () => {
    expect(THEME_SETTINGS.filter((setting) => setting.siteWide).map((each) => each.id)).toEqual([
      "animations",
    ]);
  });

  it("offers an optional token its choices, absent read as the first (5.46)", () => {
    const animations = token("animations");
    expect(animations).toMatchObject({ kind: "choice", values: ["off", "subtle", "lively"] });
    expect(DEFAULT_THEME.animations).toBeUndefined();
    expect(tokenValue(DEFAULT_THEME, animations)).toBe("off");
    expect(tokenValue({ ...copyTheme(DEFAULT_THEME), animations: "lively" }, animations)).toBe(
      "lively",
    );
  });

  it("reads and sets each token where the theme has it", () => {
    for (const setting of THEME_SETTINGS.filter(isTokenSetting)) {
      const value = tokenValue(DEFAULT_THEME, setting);
      if (setting.kind === "toggle") expect(typeof value).toBe("boolean");
      else expect(setting.values).toContain(value);
    }
    const theme = copyTheme(DEFAULT_THEME);
    setTokenValue(theme, token("cards.style"), "raised");
    setTokenValue(theme, token("spacing"), "roomy");
    expect(theme.cards.style).toBe("raised");
    expect(theme.spacing).toBe("roomy");
    expect(tokenValue(theme, token("cards.style"))).toBe("raised");
    // A group the theme doesn't hold is left alone, and reads as nothing set.
    const broken = { ...copyTheme(DEFAULT_THEME), cards: undefined } as unknown as typeof theme;
    setTokenValue(broken, token("cards.style"), "raised");
    expect(broken.cards).toBeUndefined();
    expect(tokenValue(broken, token("cards.style"))).toBe("flat");
  });

  it("keeps the smallest and largest sizes at the ends, and reads a preset's own as standard (LF-16)", () => {
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");
    expect(textScaleOf(bistro)).toBe("standard");
    // Bistro's main heading is the largest size already.
    expect(bistro.typeScale.h1.size).toBe("6xl");
    expect(textScaleSizes(bistro, "larger").h1).toBe("6xl");
    expect(textScaleSizes(DEFAULT_THEME, "smaller").h6).toBe("xs");
    // A preset no longer listed: the default theme's sizes are the standard ones.
    expect(textScaleOf({ ...DEFAULT_THEME, preset: "from-a-newer-webforge" })).toBe("standard");
    // One style sized on its own: none of the three.
    const h2 = { ...DEFAULT_THEME.typeScale.h2, size: "4xl" as const };
    expect(
      textScaleOf({ ...DEFAULT_THEME, typeScale: { ...DEFAULT_THEME.typeScale, h2 } }),
    ).toBeUndefined();
  });
});
