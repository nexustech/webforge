import { copyTheme, DEFAULT_THEME, TEXT_STYLES, themeTokensSchema } from "@webforge/model";
import { FONT_PAIRINGS, THEME_PRESETS } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  isSiteWide,
  setTokenValue,
  TOKEN_CONTROLS,
  tokenKey,
  tokenValue,
} from "./theme-controls.js";
import { named } from "./theme-words.js";

describe("the Theme tab's tokens (2.3a, PH2-15)", () => {
  it("offers every choice the theme has, from its schema, the most visible first", () => {
    expect(TOKEN_CONTROLS.map(tokenKey)).toEqual([
      // The site's movement first, after the colours and fonts drawn their own way (5.46).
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
    ]);
    // Links read "never" from older files as "hover" (#427): offered as what it becomes.
    expect(TOKEN_CONTROLS.find((control) => tokenKey(control) === "links.underline")).toEqual({
      path: ["links", "underline"],
      group: "links",
      values: ["always", "hover"],
    });
    expect(TOKEN_CONTROLS.find((control) => tokenKey(control) === "effects.noise")?.values).toBe(
      "toggle",
    );
  });

  it("offers an optional value its choices, absent read as the first, and no optional group (5.46)", () => {
    const animations = TOKEN_CONTROLS.find((control) => tokenKey(control) === "animations");
    expect(animations).toEqual({
      path: ["animations"],
      group: "animations",
      values: ["off", "subtle", "lively"],
    });
    if (animations === undefined) return;
    // Absent is Off (5.44): what the row shows for a site that never set it.
    expect(DEFAULT_THEME.animations).toBeUndefined();
    expect(tokenValue(DEFAULT_THEME, animations)).toBe("off");
    expect(tokenValue({ ...copyTheme(DEFAULT_THEME), animations: "lively" }, animations)).toBe(
      "lively",
    );
    // The site's choice, not the theme's look.
    expect(TOKEN_CONTROLS.filter(isSiteWide).map(tokenKey)).toEqual(["animations"]);
    // Every other optional key of the theme is a group or drawn its own way: none gets a row.
    const optional = Object.entries(themeTokensSchema.shape)
      .filter(([, schema]) => schema instanceof z.ZodOptional)
      .map(([key]) => key);
    expect(optional).toEqual(expect.arrayContaining(["looks", "own", "animations"]));
    const rows = new Set(TOKEN_CONTROLS.map((control) => control.path[0]));
    expect(optional.filter((key) => rows.has(key))).toEqual(["animations"]);
  });

  it("has the words for every token, value, group and undo step, so a new token only needs them", () => {
    const missing = TOKEN_CONTROLS.flatMap((control) => {
      const key = tokenKey(control);
      const keys = [
        `theme.token.${key}`,
        `theme.group.${control.group}`,
        `theme.history.${control.group}`,
        ...(control.values === "toggle"
          ? []
          : control.values.map((value) => `theme.token.${key}.${value}`)),
      ];
      return keys.filter((each) => named(each) === undefined);
    });
    expect(missing).toEqual([]);
  });

  it("names every preset, pairing and text style", () => {
    const keys = [
      ...THEME_PRESETS.map((preset) => `theme.preset.${preset.preset}`),
      ...FONT_PAIRINGS.map((pairing) => `fonts.pairing.${pairing.id}`),
      ...TEXT_STYLES.map((style) => `theme.textStyle.${style}`),
    ];
    expect(keys.filter((key) => named(key) === undefined)).toEqual([]);
  });

  it("reads and sets each token where the theme has it", () => {
    for (const control of TOKEN_CONTROLS) {
      const value = tokenValue(DEFAULT_THEME, control);
      if (control.values === "toggle") expect(typeof value).toBe("boolean");
      else expect(control.values).toContain(value);
    }
    const theme = copyTheme(DEFAULT_THEME);
    const cards = TOKEN_CONTROLS.find((control) => tokenKey(control) === "cards.style");
    const spacing = TOKEN_CONTROLS.find((control) => tokenKey(control) === "spacing");
    if (cards === undefined || spacing === undefined) throw new Error("missing tokens");
    setTokenValue(theme, cards, "raised");
    setTokenValue(theme, spacing, "roomy");
    expect(theme.cards.style).toBe("raised");
    expect(theme.spacing).toBe("roomy");
    expect(tokenValue(theme, cards)).toBe("raised");
  });
});
