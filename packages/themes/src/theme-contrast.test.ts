import {
  COLOR_ROLES,
  type ColorRole,
  DEFAULT_THEME,
  type Oklch,
  type ThemeTokens,
  themeTokensSchema,
} from "@webforge/model";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { inverseColors } from "./colors.js";
import { contrastIssues, readableShade } from "./contrast.js";
import { CURATED_THEMES } from "./curated/index.js";
import {
  MOST_CONTRAST_PAIRS,
  type ThemeContrast,
  themeContrast,
  themeContrastSchema,
} from "./theme-contrast.js";

const { inverse: _inverse, ...withoutInverse } = DEFAULT_THEME;
const GREY: Oklch = { l: 0.6, c: 0, h: 0 };
const PALE: Oklch = { l: 0.85, c: 0.12, h: 150 };

const withColors = (theme: ThemeTokens, colors: Partial<Record<ColorRole, Oklch>>) =>
  themeTokensSchema.parse({ ...theme, colors: { ...theme.colors, ...colors } });

/** `theme` with a fix's tokens sent, as setThemeTokens merges them: a colour, or every reversed one. */
function fixed(theme: ThemeTokens, tokens: Record<string, unknown>): ThemeTokens {
  const { colors, inverse } = tokens as {
    colors?: Partial<ThemeTokens["colors"]>;
    inverse?: ThemeTokens["colors"];
  };
  return themeTokensSchema.parse({
    ...theme,
    colors: { ...theme.colors, ...colors },
    ...(inverse === undefined ? {} : { inverse }),
  });
}

/** The pairs of `theme` that fail with `role` in them, in `palette`. */
const failingWith = (theme: ThemeTokens, palette: string, role: string) =>
  contrastIssues(theme).filter(
    (issue) =>
      issue.palette === palette && (issue.background === role || issue.foreground === role),
  );

/** A curated theme, in which every pair reads, as these tests start from. */
const READS = CURATED_THEMES[0] ?? DEFAULT_THEME;

const reported = (before: ThemeTokens, after: ThemeTokens): ThemeContrast => {
  const contrast = themeContrast(before, after);
  if (contrast === undefined) throw new Error("no contrast reported");
  return themeContrastSchema.parse(contrast);
};

describe("themeContrast (AS-6)", () => {
  it("reports nothing when every pair reads", () => {
    expect(contrastIssues(READS)).toEqual([]);
    expect(themeContrast(READS, READS)).toBeUndefined();
  });

  it("gives no fix for a colour no lightness makes readable", () => {
    // Light's reversed main colour: on dark grounds, beside light text and its own light label.
    const contrast = reported(READS, DEFAULT_THEME);
    const reversed = contrast.pairs.filter((pair) => pair.palette === "inverse");
    expect(reversed.length).toBeGreaterThan(0);
    expect(readableShade(DEFAULT_THEME, "primary", "inverse")).toBeUndefined();
    expect(
      reversed.filter((pair) => pair.foreground === "primary" && pair.fix !== undefined),
    ).toEqual([]);
  });

  it("lists each pair as Site Check's contrast rule finds it, with a shade of the colour the change set", () => {
    const after = withColors(READS, { primary: PALE });
    const contrast = reported(READS, after);

    const found = contrastIssues(after);
    expect(contrast.total).toBe(found.length);
    expect(contrast.pairs.map(({ new: _new, fix: _fix, ...issue }) => issue)).toEqual(found);
    expect(contrast.pairs.every((pair) => pair.new)).toBe(true);
    // The change set primary, so primary is the colour to change, even where it's the background.
    expect(new Set(contrast.pairs.map((pair) => pair.fix))).toEqual(new Set(["colors.primary"]));
    const fix = contrast.fixes["colors.primary"];
    expect(fix?.color).toEqual(readableShade(after, "primary"));
    expect(fix?.tokens).toEqual({ colors: { primary: fix?.color } });
    if (fix === undefined) throw new Error("no fix");
    expect(failingWith(fixed(after, fix.tokens), "colors", "primary")).toEqual([]);
  });

  it("lists the pairs the change made before those that failed already", () => {
    const before = withColors(READS, { accent: PALE });
    const after = withColors(before, { primary: PALE });
    const contrast = reported(before, after);

    const made = contrast.pairs.filter((pair) => pair.new);
    expect(made.length).toBeGreaterThan(0);
    expect(
      made.every((pair) => pair.foreground === "primary" || pair.background === "primary"),
    ).toBe(true);
    expect(contrast.pairs.slice(0, made.length)).toEqual(made);
    const already = contrast.pairs.slice(made.length);
    expect(already.length).toBeGreaterThan(0);
    expect(
      already.every(
        (pair) => !pair.new && (pair.foreground === "accent" || pair.background === "accent"),
      ),
    ).toBe(true);
  });

  it(`lists at most ${MOST_CONTRAST_PAIRS} pairs, with the total and that there are more`, () => {
    const grey = Object.fromEntries(COLOR_ROLES.map((role) => [role, GREY]));
    // Grey on grey, on the page and in reversed sections alike.
    const after = themeTokensSchema.parse({ ...READS, colors: grey, inverse: grey });
    const contrast = reported(READS, after);

    expect(contrast.total).toBe(contrastIssues(after).length);
    expect(contrast.total).toBeGreaterThan(MOST_CONTRAST_PAIRS);
    expect(contrast.pairs).toHaveLength(MOST_CONTRAST_PAIRS);
    expect(contrast.more).toBe(true);
    // Each colour's fix once, however many pairs it puts right.
    const keys = contrast.pairs.flatMap((pair) => (pair.fix === undefined ? [] : [pair.fix]));
    expect(Object.keys(contrast.fixes).sort()).toEqual([...new Set(keys)].sort());
  });

  it("puts a reversed colour right with the whole reversed palette, keeping every other colour", () => {
    // No reversed colours of its own: they're worked out from the page's, neutral as the ground.
    const before = themeTokensSchema.parse(withoutInverse);
    const after = withColors(before, { "neutral-content": { l: 0.35, c: 0, h: 0 } });
    const contrast = reported(before, after);

    const reversed = contrast.pairs.find(
      (pair) => pair.palette === "inverse" && pair.foreground === "base-content",
    );
    expect(reversed?.fix).toBe("inverse.base-content");
    const fix = contrast.fixes["inverse.base-content"];
    if (fix === undefined) throw new Error("no fix");
    expect(fix.tokens).toEqual({ inverse: { ...inverseColors(after), "base-content": fix.color } });
    const sent = fixed(after, fix.tokens);
    expect(failingWith(sent, "inverse", "base-content")).toEqual([]);
    const { "base-content": _changed, ...others } = inverseColors(after);
    expect(inverseColors(sent)).toMatchObject(others);
  });

  const color = fc.record({
    l: fc.double({ min: 0, max: 1, noNaN: true }),
    c: fc.double({ min: 0, max: 0.3, noNaN: true }),
    h: fc.double({ min: 0, max: 359, noNaN: true }),
  });

  it("gives a fix that reads for every colour that has one, and none where no lightness does", () => {
    fc.assert(
      fc.property(fc.constantFrom(...COLOR_ROLES), color, (role, value) => {
        const after = withColors(DEFAULT_THEME, { [role]: value });
        const contrast = themeContrast(DEFAULT_THEME, after);
        if (contrast === undefined) return;
        for (const pair of contrast.pairs) {
          const target =
            pair.fix?.split(".")[1] ??
            (pair.background === role && pair.foreground !== role
              ? pair.background
              : pair.foreground);
          const fix = pair.fix === undefined ? undefined : contrast.fixes[pair.fix];
          if (fix === undefined) {
            expect(readableShade(after, target as ColorRole, pair.palette)).toBeUndefined();
          } else {
            expect(failingWith(fixed(after, fix.tokens), pair.palette, target)).toEqual([]);
          }
        }
      }),
      { numRuns: 60 },
    );
  });
});
