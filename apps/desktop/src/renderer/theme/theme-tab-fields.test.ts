import {
  copyTheme,
  DEFAULT_THEME,
  TEXT_STYLES,
  type ThemeTokens,
  themeIdSchema,
} from "@webforge/model";
import { brandedTheme, brandFromImage, hexToOklch, THEME_SETTINGS } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import type { OwnTheme } from "../../shared/ipc/themes.js";
import { type ProvenanceInput, provenanceOf } from "../editor/provenance.js";
import { themeFieldName } from "../editor/theme-field-name.js";
import {
  shownField,
  themeTabFields,
  themeTabSettingOf,
  themeTabSettings,
} from "./theme-tab-fields.js";

/**
 * The Theme tab's fields, pinned as they were before the theme's settings were described once
 * (5.57, TS-17): every field's name, label, option group, options and value, in Simple and
 * Advanced mode. The description changes nothing people see, so this snapshot never changes with
 * it.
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

describe("the Theme tab's fields (5.57: pinned before the description)", () => {
  it.each([
    ["Simple", false],
    ["Advanced", true],
  ] as const)("draws a built-in theme in %s mode", (_mode, advanced) => {
    expect(themeTabFields(DEFAULT_THEME, [ownTheme], advanced)).toMatchSnapshot();
  });

  it.each([
    ["Simple", false],
    ["Advanced", true],
  ] as const)("draws a theme made its own way in %s mode", (_mode, advanced) => {
    expect(themeTabFields(ownWay(), [], advanced)).toMatchSnapshot();
  });

  it("draws one of the person's own themes as theirs", () => {
    expect(themeTabFields(ownTheme, [ownTheme], false)).toMatchSnapshot();
  });

  it("describes a built-in theme only while the site looks as it does (#2109)", () => {
    const said = (theme: ThemeTokens) =>
      themeTabFields(theme, [], false).find(({ name }) => name === "preset")?.help;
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
      const field = themeTabFields(theme, [], false).find(({ name }) => name === "preset");
      expect(field).toBeDefined();
      expect(field?.help).toBeUndefined();
    }
  });

  it("shows no codes and one Text size in Simple mode (LF-16)", () => {
    const simple = themeTabFields(DEFAULT_THEME, [], false);
    expect(simple.filter((field) => "code" in field && field.code === true)).toEqual([]);
    expect(simple.filter((field) => field.name.startsWith("textSize."))).toEqual([]);
    expect(simple.filter((field) => field.name === "textScale")).toHaveLength(1);
  });

  it("names every field in one order, Simple mode's and Advanced mode's", () => {
    const names = (advanced: boolean) =>
      themeTabFields(DEFAULT_THEME, [], advanced).map((f) => f.name);
    const common = [
      "preset",
      "color.primary",
      "color.secondary",
      "color.accent",
      "color.base-100",
      "color.base-content",
      "fonts.pairing",
      "fonts.heading",
      "fonts.body",
      "fonts.accent",
    ];
    const tokens = [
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
    ];
    expect(names(false)).toEqual([...common, "textScale", ...tokens]);
    expect(names(true)).toEqual([
      ...common,
      ...["h1", "h2", "h3", "h4", "h5", "h6", "body", "small"].map((style) => `textSize.${style}`),
      ...tokens,
    ]);
  });

  it("shows the essentials in Simple mode, and a size for each style in Advanced mode", () => {
    const ids = (advanced: boolean) => themeTabSettings(advanced).map((setting) => setting.id);
    const essentials = THEME_SETTINGS.filter((setting) => setting.essential).map((each) => each.id);
    expect(ids(false)).toEqual(essentials);
    expect(ids(true)).toEqual(
      essentials.flatMap((id) =>
        id === "textScale" ? TEXT_STYLES.map((style) => `typeScale.${style}.size`) : [id],
      ),
    );
    const names = (advanced: boolean) =>
      themeTabFields(DEFAULT_THEME, [], advanced).map((f) => f.name);
    expect(names(true)).toEqual(themeTabSettings(true).map(themeFieldName));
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
    const drawn = new Set(themeTabFields(DEFAULT_THEME, [], true).map((field) => field.name));
    expect(reveals.filter((name) => name === undefined || !drawn.has(name))).toEqual([]);
    // Simple mode's one Text size is what a style's size lands on there (ThemePanel's reveal).
    const simple = new Set(themeTabFields(DEFAULT_THEME, [], false).map((field) => field.name));
    expect(
      reveals.map((name) => shownField(name ?? "", false)).filter((n) => !simple.has(n)),
    ).toEqual([]);
    expect(shownField("textSize.h2", false)).toBe("textScale");
    expect(shownField("textSize.h2", true)).toBe("textSize.h2");
    expect(shownField("token.spacing", false)).toBe("token.spacing");
    // A field the tab doesn't draw is left as it is.
    expect(shownField("inverse.primary", false)).toBe("inverse.primary");
  });

  it("finds the setting each field is for, and none for a field the tab doesn't draw", () => {
    expect(themeTabSettingOf("color.primary")).toMatchObject({ kind: "colour", role: "primary" });
    expect(themeTabSettingOf("textSize.h2")?.id).toBe("typeScale.h2.size");
    expect(themeTabSettingOf("inverse.primary")).toBeUndefined();
  });
});
