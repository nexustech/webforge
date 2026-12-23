import { copyTheme, DEFAULT_THEME, type ThemeTokens, themeIdSchema } from "@webforge/model";
import { describe, expect, it } from "vitest";
import type { OwnTheme } from "../../shared/ipc/themes.js";
import { themeFields } from "./ThemePanel.js";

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
    expect(themeFields(DEFAULT_THEME, [ownTheme], advanced)).toMatchSnapshot();
  });

  it.each([
    ["Simple", false],
    ["Advanced", true],
  ] as const)("draws a theme made its own way in %s mode", (_mode, advanced) => {
    expect(themeFields(ownWay(), [], advanced)).toMatchSnapshot();
  });

  it("draws one of the person's own themes as theirs", () => {
    expect(themeFields(ownTheme, [ownTheme], false)).toMatchSnapshot();
  });

  it("shows no codes and one Text size in Simple mode (LF-16)", () => {
    const simple = themeFields(DEFAULT_THEME, [], false);
    expect(simple.filter((field) => "code" in field && field.code === true)).toEqual([]);
    expect(simple.filter((field) => field.name.startsWith("textSize."))).toEqual([]);
    expect(simple.filter((field) => field.name === "textScale")).toHaveLength(1);
  });

  it("names every field in one order, Simple mode's and Advanced mode's", () => {
    const names = (advanced: boolean) =>
      themeFields(DEFAULT_THEME, [], advanced).map((f) => f.name);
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
});
