import { TEXT_STYLES } from "@webforge/model";
import {
  FONT_PAIRINGS,
  THEME_PRESETS,
  THEME_SETTING_GROUPS,
  THEME_SETTINGS,
} from "@webforge/themes";
import { describe, expect, it } from "vitest";
import {
  groupLabel,
  settingLabel,
  TOKEN_CONTROLS,
  tokenHelp,
  valueLabel,
} from "./theme-controls.js";
import { named } from "./theme-words.js";

describe("the words of the theme's settings (2.3a, 5.57)", () => {
  it("offers every token of the description as a choice, by group", () => {
    expect(TOKEN_CONTROLS.map((setting) => setting.id)).toEqual(
      THEME_SETTINGS.filter(
        (setting) => setting.kind === "choice" || setting.kind === "toggle",
      ).map((setting) => setting.id),
    );
    expect(TOKEN_CONTROLS[0]?.id).toBe("animations");
  });

  it("names every setting and group in words, never by its id", () => {
    const unnamed = THEME_SETTINGS.filter((setting) => settingLabel(setting) === setting.id);
    expect(unnamed).toEqual([]);
    expect(THEME_SETTING_GROUPS.filter(({ id }) => groupLabel(id) === id)).toEqual([]);
    expect(groupLabel("a-group-to-come")).toBe("a-group-to-come");
  });

  it("has the words for every token, value, group and undo step, so a new token only needs them", () => {
    const missing = TOKEN_CONTROLS.flatMap((setting) => {
      const keys = [
        `theme.token.${setting.id}`,
        `theme.group.${setting.group}`,
        `theme.history.${setting.group}`,
        ...(setting.kind === "toggle"
          ? []
          : setting.values.map((value) => `theme.token.${setting.id}.${value}`)),
      ];
      return keys.filter((each) => named(each) === undefined);
    });
    expect(missing).toEqual([]);
    const buttons = TOKEN_CONTROLS.find((setting) => setting.id === "buttons.style");
    if (buttons === undefined) throw new Error("no buttons.style");
    expect(valueLabel(buttons, "outline")).not.toBe("outline");
    expect(valueLabel(buttons, "a-value-to-come")).toBe("a-value-to-come");
  });

  it("gives Animations and Shadows their help lines, and a token without one none (5.46, #1570)", () => {
    const help = TOKEN_CONTROLS.filter((setting) => tokenHelp(setting) !== undefined);
    expect(help.map((setting) => setting.id)).toEqual(["animations", "shadow"]);
  });

  it("names every preset, pairing and text style", () => {
    const keys = [
      ...THEME_PRESETS.map((preset) => `theme.preset.${preset.preset}`),
      ...FONT_PAIRINGS.map((pairing) => `fonts.pairing.${pairing.id}`),
      ...TEXT_STYLES.map((style) => `theme.textStyle.${style}`),
    ];
    expect(keys.filter((key) => named(key) === undefined)).toEqual([]);
  });
});
