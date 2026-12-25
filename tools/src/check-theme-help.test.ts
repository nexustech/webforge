import { readFileSync } from "node:fs";
import { join } from "node:path";
import { settingLabelKey, THEME_SETTINGS, type ThemeSetting } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { checkThemeHelp, THEME_PAGE } from "./check-theme-help.js";

const PAGE = readFileSync(join(import.meta.dirname, "../../docs/help", THEME_PAGE), "utf8");

/** The page with `find` changed to `to`, which must be there to change. */
function changed(find: string, to: string): string {
  expect(PAGE).toContain(find);
  return PAGE.replace(find, to);
}

describe("the Themes page's check (#2109, #2113)", () => {
  it("finds every setting, theme and font pairing on the repository's page", () => {
    expect(checkThemeHelp(PAGE)).toEqual([]);
  });

  it("fails a setting that isn't named in bold where the theme's settings are", () => {
    const missing = [
      expect.stringContaining("**Card style** (cards.style) isn't named in bold in \"Choosing"),
    ];
    expect(checkThemeHelp(changed("**Card style:**", "Card style:"))).toEqual(missing);
    // Elsewhere on the page doesn't count, nor among Theme Studio's for one the Theme tab shows.
    const gone = changed("**Card style:**", "Card style:");
    expect(checkThemeHelp(`${gone}\n\nSee **Card style**.\n`)).toEqual(missing);
    expect(
      checkThemeHelp(gone.replace("## Theme Studio\n", "## Theme Studio\n\n**Card style**\n")),
    ).toEqual(missing);
    // A colour only Theme Studio shows may be in either.
    expect(checkThemeHelp(changed("**Third surface:**", "Third surface:"))).toEqual([
      expect.stringMatching(/\*\*Third surface\*\*.*or "Theme Studio"/),
    ]);
  });

  it("says which section is gone, not each setting named in it", () => {
    expect(checkThemeHelp(changed("## Theme Studio\n", "## The studio\n"))).toEqual([
      expect.stringContaining('there\'s no section "Theme Studio"'),
    ]);
  });

  it("asks for a label twice when it names two kinds of setting", () => {
    // The colour's is still there: the font's, taken off, isn't covered by it.
    expect(checkThemeHelp(changed("and **Accent** fonts", "and Accent fonts"))).toEqual([
      expect.stringMatching(/\*\*Accent\*\* \(colors\.secondary, fonts\.accent\).* 2 times/),
    ]);
  });

  it("asks for a label once for settings of one kind in different groups, such as a reversed colour", () => {
    const named = (ids: readonly string[]) =>
      checkThemeHelp(
        changed("**Third surface:**", "Third surface:"),
        THEME_SETTINGS.filter(({ id }) => ids.includes(id)),
      );
    const both = ["colors.base-300", "inverse.base-300"];
    expect(named(both)).toEqual([
      expect.stringContaining("**Third surface** (colors.base-300) isn't named in bold in"),
    ]);
    expect(
      new Set(THEME_SETTINGS.filter(({ id }) => both.includes(id)).map((s) => s.group)).size,
    ).toBe(2);
  });

  it("fails a setting added to the description without a line in the help", () => {
    const shadow = THEME_SETTINGS.find(({ id }) => id === "shadow");
    if (shadow === undefined) throw new Error("no shadow setting");
    // Stands in for a new setting: a message the page doesn't have in bold.
    const added = { ...shadow, id: "shadow.strong" } as ThemeSetting;
    expect(settingLabelKey(added)).toBe("theme.token.shadow.strong");
    expect(checkThemeHelp(PAGE, [...THEME_SETTINGS, added])).toEqual([
      expect.stringContaining("**Strong** (shadow.strong)"),
    ]);
  });

  it("fails a theme or font pairing that's missing, or worded another way", () => {
    expect(checkThemeHelp(changed("pubs and bakeries", "and bakeries"))).toEqual([
      expect.stringContaining("the theme **Bistro** isn't there with its words"),
    ]);
    expect(checkThemeHelp(changed("- **Bookish:** Like a printed book", "- Bookish"))).toEqual([
      expect.stringContaining("the font pairing **Bookish** isn't there with its words"),
    ]);
  });
});
