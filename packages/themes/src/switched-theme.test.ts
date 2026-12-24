import {
  DEFAULT_THEME,
  type IsColorField,
  OWN_COLORS_MAX,
  type OwnColor,
  type SiteDoc,
  type ThemeTokens,
  themeTokensSchema,
} from "@webforge/model";
import { testNode, testSite } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { themePreset } from "./presets.js";
import { looksAsBuiltIn, switchedTheme } from "./switched-theme.js";

const bistro = themePreset("bistro") ?? DEFAULT_THEME;

/** Text's `lookColor` is the one colour field: a text that reads `own-…` isn't a use. */
const isColorField: IsColorField = (_type, field) => field === "lookColor";

const colour = (id: string): OwnColor => ({ id, name: id, color: { l: 0.5, c: 0.1, h: 20 } });
const colours = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => colour(`${prefix}${index}`));
const ids = (theme: ThemeTokens) => theme.ownColors?.map(({ id }) => id);

/** A site with `theme` over the default one, its home page using each of the colours `used`. */
function site(theme: Partial<ThemeTokens>, used: readonly string[] = []): SiteDoc {
  return testSite(
    used.map((id) => testNode("Text", `text-${id}`, { lookColor: `own-${id}` })),
    { theme: { ...DEFAULT_THEME, ...theme } },
  );
}

describe("switchedTheme (#2788, #2109)", () => {
  it("is the theme taken, as a copy, for a site with nothing of its own", () => {
    const taken = switchedTheme(site({}), bistro, isColorField);
    expect(taken).toEqual(bistro);
    expect(taken).not.toBe(bistro);
    expect(taken.colors).not.toBe(bistro.colors);
  });

  it("keeps the site's own colours after the theme's, whose colour of the same id wins", () => {
    const next = { ...bistro, ownColors: [colour("moss"), { ...colour("sky"), name: "Sky blue" }] };
    const taken = switchedTheme(
      site({ ownColors: [colour("sky"), colour("clay")] }),
      next,
      isColorField,
    );
    expect(taken.ownColors).toEqual([
      colour("moss"),
      { ...colour("sky"), name: "Sky blue" },
      colour("clay"),
    ]);
  });

  it("keeps the site's Animations, set or not, never the theme's (5.44)", () => {
    const moving = { ...bistro, animations: "subtle" } as const;
    expect(switchedTheme(site({ animations: "lively" }), moving, isColorField).animations).toBe(
      "lively",
    );
    expect(switchedTheme(site({}), moving, isColorField)).not.toHaveProperty("animations");
  });

  it("stays a theme past the most own colours, dropping none the site or its looks use", () => {
    // Both full: the site uses its last colour, and the theme's Buttons take the theme's last.
    const mine = colours("mine", OWN_COLORS_MAX);
    const theirs = colours("theirs", OWN_COLORS_MAX);
    const lastOfMine = `mine${OWN_COLORS_MAX - 1}`;
    const lastOfTheirs = `theirs${OWN_COLORS_MAX - 1}`;
    const next: ThemeTokens = {
      ...bistro,
      ownColors: theirs,
      looks: { Button: { lookColor: `own-${lastOfTheirs}` } },
    };

    const taken = switchedTheme(site({ ownColors: mine }, [lastOfMine]), next, isColorField);
    expect(themeTokensSchema.safeParse(taken).success).toBe(true);
    // One of the theme's unused colours gives way, its last; the order they're listed in stays.
    expect(ids(taken)).toEqual([
      ...theirs.map(({ id }) => id).filter((id) => id !== `theirs${OWN_COLORS_MAX - 2}`),
      lastOfMine,
    ]);
  });

  it("drops none of the colours a site uses, however many", () => {
    const mine = colours("mine", OWN_COLORS_MAX);
    const used = mine.map(({ id }) => id);
    const next = { ...bistro, ownColors: colours("theirs", 5) };
    expect(ids(switchedTheme(site({ ownColors: mine }, used), next, isColorField))).toEqual(used);
  });
});

describe("looksAsBuiltIn (#2109)", () => {
  it("holds for a built-in theme, whatever own colours and Animations the site has", () => {
    expect(looksAsBuiltIn(bistro)).toBe(true);
    const kept = { ...bistro, ownColors: [colour("sky")], animations: "lively" } as const;
    expect(looksAsBuiltIn({ ...kept, ownColors: [...kept.ownColors] })).toBe(true);
  });

  it("doesn't once any other part of it changes, nor for one this app doesn't list", () => {
    const { primary: _primary, ...others } = bistro.colors;
    const blue = { ...others, primary: { l: 0.5, c: 0.2, h: 260 } };
    expect(looksAsBuiltIn({ ...bistro, colors: blue })).toBe(false);
    expect(looksAsBuiltIn({ ...bistro, fonts: DEFAULT_THEME.fonts })).toBe(false);
    expect(looksAsBuiltIn({ ...bistro, preset: "from-a-newer-version" })).toBe(false);
  });
});
