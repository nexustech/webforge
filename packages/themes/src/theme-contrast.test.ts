import {
  COLOR_ROLES,
  type ColorRole,
  DEFAULT_THEME,
  type Oklch,
  type ThemeTokens,
  themeTokensSchema,
} from "@webforge/model";
import { scaledTestTimeout } from "@webforge/test-run";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { inverseColors } from "./colors.js";
import { type ContrastIssue, contrastIssues, readableShade } from "./contrast.js";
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

/**
 * `theme` with a fix's tokens sent, as setThemeTokens merges them: page colours over the page's,
 * and reversed ones over the theme's own, or as its own when it has none (which must then be all).
 */
function sent(theme: ThemeTokens, tokens: ThemeContrast["fixes"][string]["tokens"]): ThemeTokens {
  return themeTokensSchema.parse(
    "colors" in tokens
      ? { ...theme, colors: { ...theme.colors, ...tokens.colors } }
      : { ...theme, inverse: { ...theme.inverse, ...tokens.inverse } },
  );
}

/** Whether `pair` reads in `theme`. */
const reads = (theme: ThemeTokens, pair: ContrastIssue) =>
  !contrastIssues(theme).some(
    (issue) =>
      issue.palette === pair.palette &&
      issue.background === pair.background &&
      issue.foreground === pair.foreground,
  );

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
    // Light's reversed main colour as it was before #2879, which sites made then still have: with
    // near-white text on it, below AA on its reversed grounds or under its text at any lightness.
    const primary: Oklch = { l: 0.555, c: 0.233, h: 277.117 };
    const before2879 = sent(DEFAULT_THEME, {
      inverse: { primary, "primary-content": { l: 0.96, c: 0.018, h: 272.314 } },
    });
    const contrast = reported(READS, before2879);
    const reversed = contrast.pairs.filter(
      (pair) => pair.palette === "inverse" && pair.foreground === "primary",
    );
    expect(reversed.length).toBeGreaterThan(0);
    expect(reversed.filter((pair) => pair.fix !== undefined)).toEqual([]);
    const withPrimary = (issue: ContrastIssue) =>
      issue.palette === "inverse" &&
      (issue.background === "primary" || issue.foreground === "primary");
    for (let l = 0; l <= 1; l += 0.01) {
      const tried = sent(before2879, { inverse: { primary: { ...primary, l } } });
      expect(contrastIssues(tried).some(withPrimary)).toBe(true);
    }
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
    expect(failingWith(sent(after, fix.tokens), "colors", "primary")).toEqual([]);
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

  it("puts two reversed colours right with each colour alone, on a theme with its own", () => {
    const own = inverseColors(READS);
    // Reversed sections' text, and their main colour's label, each the colour under it.
    const after = themeTokensSchema.parse({
      ...READS,
      inverse: { ...own, "base-content": own["base-100"], "primary-content": own.primary },
    });
    const contrast = reported(READS, after);

    const text = contrast.fixes["inverse.base-content"];
    const label = contrast.fixes["inverse.primary-content"];
    if (text === undefined || label === undefined) throw new Error("no fixes");
    expect(text.tokens).toEqual({ inverse: { "base-content": text.color } });
    expect(label.tokens).toEqual({ inverse: { "primary-content": label.color } });
    // Sent in turn, either way round, neither undoes the other.
    for (const both of [
      sent(sent(after, text.tokens), label.tokens),
      sent(sent(after, label.tokens), text.tokens),
    ]) {
      expect(contrast.pairs.every((pair) => pair.fix === undefined || reads(both, pair))).toBe(
        true,
      );
    }
  });

  /** A curated theme's colours with no reversed colours of its own: nine reversed pairs fail. */
  const withoutOwn = themeTokensSchema.parse({ ...withoutInverse, colors: READS.colors });

  it("puts a page colour right where reversed sections copy it too, on a theme without its own", () => {
    // Neutral is reversed sections' ground: a pale one fails on the page and in them.
    const after = withColors(withoutOwn, { neutral: PALE });
    const contrast = reported(withoutOwn, after);

    const made = contrast.pairs.filter((pair) => pair.new);
    expect(made.some((pair) => pair.palette === "inverse")).toBe(true);
    expect(made.every((pair) => pair.fix === "colors.neutral")).toBe(true);
    const fix = contrast.fixes["colors.neutral"];
    if (fix === undefined) throw new Error("no fix");
    expect(fix.tokens).toEqual({ colors: { neutral: fix.color } });
    const fixed = sent(after, fix.tokens);
    expect(made.every((pair) => reads(fixed, pair))).toBe(true);
  });

  it("sends every reversed fix with the whole palette, the others' shades in it, on a theme without its own", () => {
    // A near-black second colour: it reads on the page, not on reversed sections' dark ground.
    const after = withColors(withoutOwn, { secondary: { l: 0, c: 0.2, h: 0 } });
    const contrast = reported(withoutOwn, after);
    const reversed = Object.entries(contrast.fixes).filter(([key]) => key.startsWith("inverse."));
    expect(reversed.length).toBeGreaterThanOrEqual(2);
    const [first, second] = reversed;
    if (first === undefined || second === undefined) throw new Error("no fixes");
    expect(first[1].tokens).toEqual(second[1].tokens);
    expect(Object.keys("inverse" in first[1].tokens ? first[1].tokens.inverse : {})).toHaveLength(
      COLOR_ROLES.length,
    );
    const both = sent(sent(after, first[1].tokens), second[1].tokens);
    const given = contrast.pairs.filter((pair) => pair.fix === first[0] || pair.fix === second[0]);
    expect(given.length).toBeGreaterThanOrEqual(2);
    expect(given.every((pair) => reads(both, pair))).toBe(true);
  });

  const color = fc.record({
    l: fc.double({ min: 0, max: 1, noNaN: true }),
    c: fc.double({ min: 0, max: 0.3, noNaN: true }),
    h: fc.double({ min: 0, max: 359, noNaN: true }),
  });

  /** Every curated theme, with its own reversed colours and without them. */
  const bases = CURATED_THEMES.flatMap((theme) => {
    const { inverse: _own, ...rest } = theme;
    return [theme, themeTokensSchema.parse(rest)];
  });
  // Up to a whole palette, as an AI usually sends one.
  const somePage = fc.dictionary(fc.constantFrom(...COLOR_ROLES), color, {
    maxKeys: COLOR_ROLES.length,
  });
  const someReversed = fc.dictionary(fc.constantFrom(...COLOR_ROLES), color, { maxKeys: 4 });

  /** Every fix of `contrast` sent to `after`, in order or reversed. */
  const allSent = (after: ThemeTokens, contrast: ThemeContrast, reversed: boolean) => {
    const fixes = Object.values(contrast.fixes);
    return (reversed ? [...fixes].reverse() : fixes).reduce(
      (theme, fix) => sent(theme, fix.tokens),
      after,
    );
  };

  it("leaves every pair given a fix reading, where a page fix's fallback once undid an earlier one", () => {
    // Found by the property below on PR 2189's re-review: dark Atelier without reversed colours of
    // its own, its neutral and accent black. Neutral's fallback undid accent's reversed pairs.
    const atelier = CURATED_THEMES.find(
      (theme) => theme.preset === "atelier" && theme.scheme === "dark",
    );
    if (atelier === undefined) throw new Error("no dark Atelier");
    const { inverse: _own, ...rest } = atelier;
    const before = themeTokensSchema.parse(rest);
    const black = { l: 0, c: 0, h: 0 };
    const after = withColors(before, { neutral: black, accent: black });
    const contrast = reported(before, after);
    for (const reversed of [false, true]) {
      const all = allSent(after, contrast, reversed);
      expect(contrast.pairs.filter((pair) => pair.fix !== undefined && !reads(all, pair))).toEqual(
        [],
      );
    }
  });

  it(
    "gives fixes that, sent in any order, leave every pair they're given for reading",
    () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...bases),
          somePage,
          someReversed,
          fc.boolean(),
          (before, page, reversed, backwards) => {
            const after = themeTokensSchema.parse({
              ...before,
              colors: { ...before.colors, ...page },
              ...(before.inverse === undefined
                ? {}
                : { inverse: { ...before.inverse, ...reversed } }),
            });
            const contrast = themeContrast(before, after);
            if (contrast === undefined) return;
            themeContrastSchema.parse(contrast);
            const all = allSent(after, contrast, backwards);
            for (const pair of contrast.pairs) {
              if (pair.fix !== undefined) expect(reads(all, pair)).toBe(true);
            }
          },
        ),
        { numRuns: 300 },
      );
    },
    // 300 whole-palette changes on every curated theme, the size at which this property found a
    // counterexample (PR 2189): 1.9–5.2 s on Windows runners, against the project's 5 s (#2464).
    scaledTestTimeout(20_000),
  );
});
