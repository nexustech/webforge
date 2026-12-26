import {
  COLOR_ROLES,
  copyTheme,
  DEFAULT_THEME,
  TEXT_STYLES,
  type ThemeTokens,
  themeIdSchema,
} from "@webforge/model";
import {
  brandedTheme,
  brandFromImage,
  hexToOklch,
  inverseColors,
  ownColorIssues,
  readableShade,
  THEME_PRESETS,
  THEME_SETTING_GROUPS,
  THEME_SETTINGS,
} from "@webforge/themes";
import { describe, expect, it } from "vitest";
import type { OwnTheme } from "../../shared/ipc/themes.js";
import { type ProvenanceInput, provenanceOf } from "../editor/provenance.js";
import {
  OWN_COLOURS_FIELD,
  suggestedShade,
  THEME_TAB_ROWS,
  themeTabFields,
  themeTabGroupOf,
  themeTabSettingOf,
} from "./theme-tab-fields.js";

/**
 * The Theme tab's fields, pinned: every field's name, label, option group, options and value, the
 * same in Simple and Advanced mode (TS-20). A change to how the settings are described (5.57, TS-17)
 * that isn't meant to be seen leaves this snapshot as it is.
 */

/** A theme of the person's own, listed first. */
const ownTheme: OwnTheme = {
  ...copyTheme(DEFAULT_THEME),
  own: { id: themeIdSchema.parse("th-0000000001"), name: "Harbour" },
};

/**
 * A theme the person has made their own way: fonts that are no pairing, sizes set one by one, a
 * preset this app doesn't list (a newer version's), and the site's Animations set.
 */
function ownWay(): ThemeTokens {
  const theme = copyTheme(DEFAULT_THEME);
  theme.preset = "from-a-newer-version";
  theme.fonts.heading = { family: "Merriweather", fallback: "serif" };
  theme.fonts.body = { family: "Atkinson Hyperlegible", fallback: "sans-serif" };
  theme.typeScale.h1.size = "sm";
  theme.animations = "lively";
  return theme;
}

/** The names of the colour fields `theme` has a warning on. */
const warnedColours = (theme: ThemeTokens) =>
  themeTabFields(theme, []).flatMap((field) =>
    field.kind === "themeColor" && field.warnings.length > 0 ? [field.name] : [],
  );

describe("the Theme tab's fields (5.57)", () => {
  it("draws a built-in theme", () => {
    expect(themeTabFields(DEFAULT_THEME, [ownTheme])).toMatchSnapshot();
  });

  it("warns of no colour on a new site, so marks no folded group (#2879)", () => {
    for (const theme of THEME_PRESETS) {
      expect(warnedColours(theme), theme.preset).toEqual([]);
      // Begun with a brand colour in Start a Site (#2893).
      const brand = brandFromImage([{ color: hexToOklch("#f1c40f"), share: 1 }], theme);
      if (brand === undefined) throw new Error("no brand from the colour");
      expect(warnedColours(brandedTheme(theme, brand)), theme.preset).toEqual([]);
    }
  });

  it("draws a theme made its own way", () => {
    expect(themeTabFields(ownWay(), [])).toMatchSnapshot();
  });

  it("draws one of the person's own themes as theirs", () => {
    expect(themeTabFields(ownTheme, [ownTheme])).toMatchSnapshot();
  });

  it("describes a built-in theme only while the site looks as it does (#2109)", () => {
    const said = (theme: ThemeTokens) =>
      themeTabFields(theme, []).find(({ name }) => name === "preset")?.help;
    const words = "Plain and bright, a neutral start for any business";
    const began = "Began as “Light”, with changes since";
    expect(said(DEFAULT_THEME)).toBe(words);

    // What the site keeps in any theme is no change to this one.
    const kept = copyTheme(DEFAULT_THEME);
    kept.animations = "lively";
    kept.ownColors = [{ id: "sky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } }];
    expect(said(kept)).toBe(words);

    // Start a Site's brand colour: the theme it sends with it (`themeOf`, start/quick-start.ts).
    const red = [{ color: hexToOklch("#c0392b"), share: 1 }];
    const brand = brandFromImage(red, DEFAULT_THEME);
    if (brand === undefined) throw new Error("no brand from the colour");
    expect(said(brandedTheme(DEFAULT_THEME, brand))).toBe(began);

    // An AI's setThemeTokens, which sets tokens and names no theme of the person's.
    const dark = copyTheme(DEFAULT_THEME);
    dark.colors["base-100"] = { l: 0.2, c: 0.01, h: 260 };
    expect(said(dark)).toBe(began);
    const paired = copyTheme(DEFAULT_THEME);
    paired.fonts.heading = { family: "Merriweather", fallback: "serif" };
    expect(said(paired)).toBe(began);
  });

  it("says nothing of a theme begun from one this app doesn't list, the person's own too (#2109)", () => {
    for (const theme of [ownWay(), { ...ownWay(), own: ownTheme.own }]) {
      const field = themeTabFields(theme, []).find(({ name }) => name === "preset");
      expect(field).toBeDefined();
      expect(field?.help).toBeUndefined();
    }
  });

  it("shows codes, ratios and sizes in px in groups that start folded only (TS-20)", () => {
    const theme = copyTheme(DEFAULT_THEME);
    // Too pale to read, so its rows warn.
    theme.colors.primary = { l: 0.85, c: 0.08, h: 277 };
    const folded = new Set(THEME_SETTING_GROUPS.filter((each) => each.folded).map(({ id }) => id));
    const coded = themeTabFields(theme, []).filter(
      (field) =>
        (field.kind === "themeColor" &&
          (field.code !== false || field.warnings.some((each) => /\d:1/.test(each)))) ||
        (field.kind === "select" && field.options.some(({ label }) => /\bpx\b/.test(label))),
    );
    // Every colour of the page and of reversed sections, and each kind of text, so it looks at
    // something.
    expect(coded).toHaveLength(COLOR_ROLES.length * 2 + TEXT_STYLES.length);
    expect(coded.filter((field) => !folded.has(field.optionGroup?.id ?? ""))).toEqual([]);
  });

  it("names every field in one order, the open colours again in Every colour", () => {
    const names = themeTabFields(DEFAULT_THEME, []).map((field) => field.name);
    const open = ["primary", "secondary", "accent", "base-100", "base-content"];
    expect(names).toEqual([
      "preset",
      ...open.map((role) => `color.${role}`),
      "imageColours",
      "ownColors",
      "oneOffColours",
      ...open.map((role) => `everyColour.${role}`),
      ...COLOR_ROLES.filter((role) => !open.includes(role)).map((role) => `color.${role}`),
      ...COLOR_ROLES.map((role) => `inverse.${role}`),
      "fonts.pairing",
      "fonts.heading",
      "fonts.body",
      "fonts.accent",
      "textScale",
      ...["h1", "h2", "h3", "h4", "h5", "h6", "body", "small"].map((style) => `textSize.${style}`),
      ...["h1", "h2", "h3", "h4", "h5", "h6", "body", "small"].flatMap((style) => [
        `typeScale.${style}.weight`,
        `typeScale.${style}.leading`,
      ]),
      "token.animations",
      "token.headings.case",
      "token.headings.tracking",
      "token.buttons.shape",
      "token.buttons.size",
      "token.buttons.style",
      "token.links.underline",
      "token.radius.box",
      "token.radius.field",
      "token.radius.selector",
      "token.images.corners",
      "token.cards.style",
      "token.sections.rhythm",
      "token.spacing",
      "token.shadow",
      "token.border",
      "token.effects.depth",
      "token.effects.noise",
    ]);
    // Each name once: a row's id and what its change comes back as.
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(THEME_TAB_ROWS.map((row) => row.name));
  });

  it("has every setting of the theme (TS-23)", () => {
    const shown = new Set(THEME_TAB_ROWS.map(({ name }) => themeTabSettingOf(name)?.id));
    expect(THEME_SETTINGS.filter(({ id }) => !shown.has(id))).toEqual([]);
  });

  it("tells a group's rows apart by name: Heading 1 weight, Heading 1 line height", () => {
    const labels = themeTabFields(DEFAULT_THEME, [])
      .filter((field) => field.optionGroup?.id === "textWeight")
      .map((field) => field.label);
    expect(labels.slice(0, 2)).toEqual(["Heading 1 weight", "Heading 1 line height"]);
    expect(new Set(labels).size).toBe(TEXT_STYLES.length * 2);
  });

  it("shows reversed sections' colours as the theme has them, and a shade that reads there", () => {
    // Pale words on a pale colour in reversed sections alone, for a theme with colours of its own
    // there; and one without, whose own are made from the page's.
    const theme = copyTheme(DEFAULT_THEME);
    if (theme.inverse === undefined) throw new Error("the default theme has reversed colours");
    theme.inverse["base-content"] = { ...theme.inverse["base-100"] };
    const { inverse: _own, ...without } = copyTheme(DEFAULT_THEME);
    without.colors["neutral-content"] = { ...without.colors.neutral };
    for (const tokens of [theme, without]) {
      const field = themeTabFields(tokens, []).find(({ name }) => name === "inverse.base-content");
      if (field?.kind !== "themeColor") throw new Error("no reversed text colour");
      expect(field.value).toEqual(inverseColors(tokens)["base-content"]);
      expect(field.warnings.length).toBeGreaterThan(0);
      expect(field.suggestion?.()).toEqual({
        value: readableShade(tokens, "base-content", "inverse"),
        label: "Use a lighter shade",
      });
      // The page's own reads, so it has none.
      expect(suggestedShade(tokens, "colors", "base-content")).toBeUndefined();
    }
  });

  it("gives Your colours no sign for a colour that's hard to read as text: it may be a background's", () => {
    const theme = copyTheme(DEFAULT_THEME);
    theme.ownColors = [{ id: "cream", name: "Cream", color: { l: 0.95, c: 0.03, h: 90 } }];
    expect(ownColorIssues(theme)).not.toEqual([]);
    const field = themeTabFields(theme, []).find(({ name }) => name === OWN_COLOURS_FIELD);
    expect(field?.kind).toBe("block");
    expect(field?.warning).toBeUndefined();
  });

  it("finds a group's rows by the group's name, folded or open", () => {
    const field = (name: string) =>
      themeTabFields(DEFAULT_THEME, []).find((each) => each.name === name);
    expect(field("color.neutral")?.alsoCalled).toBe("every colour");
    expect(field("color.primary")?.alsoCalled).toBe("colours");
  });

  it("suggests the nearest shade that reads, darker or lighter, worked out once for a theme (#1174)", () => {
    const theme = copyTheme(DEFAULT_THEME);
    // On this light theme, a pale colour reads once darker, and pale words on it once darker too.
    theme.colors.primary = { l: 0.85, c: 0.08, h: 277 };
    const darker = suggestedShade(theme, "colors", "primary");
    expect(darker?.label).toBe("Use a darker shade");
    expect(darker?.value).toEqual(readableShade(theme, "primary"));
    expect(darker?.value.l).toBeLessThan(0.85);

    // Light words on a dark colour, not light enough.
    const dark = copyTheme(DEFAULT_THEME);
    dark.colors.neutral = { l: 0.25, c: 0.02, h: 260 };
    dark.colors["neutral-content"] = { l: 0.5, c: 0.02, h: 260 };
    const lighter = suggestedShade(dark, "colors", "neutral-content");
    expect(lighter?.label).toBe("Use a lighter shade");
    expect(lighter?.value.l).toBeGreaterThan(0.5);

    // A field asks this theme's again at each draw, from new functions: the same answer, not a search.
    const asked = () => {
      const field = themeTabFields(theme, []).find(({ name }) => name === "everyColour.primary");
      return field?.kind === "themeColor" ? field.suggestion?.() : undefined;
    };
    expect(asked()).toBe(darker);
    expect(asked()).toBe(darker);
    // None for a colour that reads, and another theme has its own.
    expect(suggestedShade(DEFAULT_THEME, "colors", "primary")).toBeUndefined();
  });

  it("reveals what the Edit panel's Theme's: … names as a field the tab draws (CT-3)", () => {
    const input: ProvenanceInput = {
      name: "lookCorners",
      label: "Corners",
      own: undefined,
      look: undefined,
      initial: "default",
      responsive: true,
      breakpoint: "desktop",
      type: "Button",
      item: "Button",
      corners: "field",
      classes: "",
      theme: DEFAULT_THEME,
    };
    const reveals = [
      ...(["box", "field"] as const).map((corners) => ({ corners })),
      { name: "lookShadow" },
      { name: "lookBorder" },
      ...TEXT_STYLES.map((textStyle) => ({ name: "lookSize", textStyle })),
    ].map((change) => provenanceOf({ ...input, ...change })?.reveal);
    const drawn = new Set(themeTabFields(DEFAULT_THEME, []).map((field) => field.name));
    expect(reveals.filter((name) => name === undefined || !drawn.has(name))).toEqual([]);
    // Each with its group, which the reveal opens first.
    expect(reveals.filter((name) => themeTabGroupOf(name ?? "") === undefined)).toEqual([]);
    expect(themeTabGroupOf("textSize.h2")).toBe("textEach");
    expect(themeTabGroupOf("color.primary")).toBe("colors");
  });

  it("finds the setting each field is for, and none for a tool's or a name it doesn't have", () => {
    expect(themeTabSettingOf("color.primary")).toMatchObject({ kind: "colour", role: "primary" });
    // A colour's second row is the same setting.
    expect(themeTabSettingOf("everyColour.primary")).toBe(themeTabSettingOf("color.primary"));
    expect(themeTabSettingOf("textSize.h2")?.id).toBe("typeScale.h2.size");
    expect(themeTabSettingOf("inverse.primary")).toMatchObject({ palette: "inverse" });
    expect(themeTabSettingOf("oneOffColours")).toBeUndefined();
    expect(themeTabSettingOf("nothing")).toBeUndefined();
  });
});
