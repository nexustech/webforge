import { DEFAULT_THEME, INVERSE_THEME, type Oklch, type ThemeTokens } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  AA_LARGE,
  contrastRatio,
  drawnColor,
  hexToOklch,
  inverseColors,
  ownColorOf,
  resolveColorRef,
  SURFACES,
  shadeOf,
} from "./colors.js";
import { ownColorIssues } from "./contrast.js";
import { THEME_PRESETS } from "./presets.js";
import { surfaceOf } from "./surface.js";
import { darkGroundsOf, oklchCss, themeCss, themeShape, themeValuesCss } from "./theme-css.js";

// The person's own colours in the theme (TC-1a, #1217): their values, their shades, their value in
// reversed sections, their CSS and their contrast.

const SKY: Oklch = { l: 0.62, c: 0.14, h: 240 };

/** The default theme with `colours` of the person's own. */
const withColours = (...colours: { id: string; name: string; color: Oklch }[]): ThemeTokens => ({
  ...DEFAULT_THEME,
  ownColors: colours,
});

/** The page's own colours' block in the theme's CSS (the one in the phone query is the type's). */
const PAGE = `:root, [data-theme="${DEFAULT_THEME.preset}"]`;

/** The declarations in `css`'s block that starts with `selector`, up to its closing brace. */
const block = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at === -1 ? "" : css.slice(at, css.indexOf("\n}", at));
};

describe("the person's own colours (TC-1a, #1217)", () => {
  it("resolve by id, with shades and opacity as the colour roles have them", () => {
    const theme = withColours({ id: "sky", name: "Sky", color: SKY });

    expect(resolveColorRef(theme, "own-sky", "mark")).toEqual({ color: SKY, opacity: 1 });
    expect(resolveColorRef(theme, "own-sky-300/50", "mark")).toEqual({
      color: shadeOf(SKY, 300),
      opacity: 0.5,
    });
    // One the theme doesn't have draws nothing, and is measured as nothing.
    expect(resolveColorRef(theme, "own-moss", "mark")).toBeUndefined();
    expect(resolveColorRef(DEFAULT_THEME, "own-sky", "mark")).toBeUndefined();
  });

  it("are variables of the theme's CSS, with their shades, in both palettes, by id only", () => {
    const name = "Rosa's red\"; } body { color: red";
    const css = themeCss(withColours({ id: "sky", name, color: SKY }));

    // Utilities that read the variables, so a new value needs no new compile.
    const utilities = block(css, "@theme inline");
    expect(utilities).toContain("--color-own-sky: var(--wf-color-own-sky);");
    expect(utilities).toContain("--color-own-sky-300: var(--wf-color-own-sky-300);");
    // Their values, the page's and reversed sections'.
    expect(block(css, PAGE)).toContain(`--wf-color-own-sky: ${oklchCss(SKY)};`);
    expect(block(css, PAGE)).toContain(`--wf-color-own-sky-300: ${oklchCss(shadeOf(SKY, 300))};`);
    expect(block(css, `[data-theme="${INVERSE_THEME}"]`)).toContain("--wf-color-own-sky:");
    // A name is never written into CSS.
    expect(css).not.toContain("Rosa");
    expect(css).not.toContain("color: red");
  });

  it("change the shape only when one is added or removed: a value or a name needs no compile", () => {
    const sky = withColours({ id: "sky", name: "Sky", color: SKY });
    const renamed = withColours({ id: "sky", name: "Sky blue", color: { l: 0.4, c: 0.2, h: 30 } });
    const more = withColours(
      { id: "sky", name: "Sky", color: SKY },
      { id: "moss", name: "Moss", color: SKY },
    );

    expect(themeCss(themeShape(renamed))).toBe(themeCss(themeShape(sky)));
    expect(themeCss(themeShape(more))).not.toBe(themeCss(themeShape(sky)));
    expect(themeCss(themeShape(DEFAULT_THEME))).not.toBe(themeCss(themeShape(sky)));
    // The values follow the shape's stylesheet, in both palettes.
    const values = themeValuesCss(renamed);
    expect(block(values, PAGE)).toContain(
      `--wf-color-own-sky: ${oklchCss({ l: 0.4, c: 0.2, h: 30 })};`,
    );
    expect(block(values, `[data-theme="${INVERSE_THEME}"]`)).toContain("--wf-color-own-sky:");
  });

  it("are measured as the brand colours are, on every surface and in reversed sections", () => {
    const pale: Oklch = { l: 0.95, c: 0.03, h: 90 };
    const theme = withColours(
      { id: "pale", name: "Pale", color: pale },
      { id: "ink", name: "Ink", color: { l: 0.25, c: 0.05, h: 260 } },
    );
    const issues = ownColorIssues(theme);

    expect(issues.filter((issue) => issue.palette === "colors").map((issue) => issue.id)).toEqual([
      "pale",
      "pale",
      "pale",
    ]);
    expect(issues[0]).toMatchObject({ background: "base-100", required: 3 });
    expect(issues[0]?.ratio).toBeLessThan(3);
    // A theme without any has nothing to measure.
    expect(ownColorIssues(DEFAULT_THEME)).toEqual([]);
  });
});

describe("the person's own colours in reversed sections (#2946)", () => {
  /** Every colour of a 6 × 6 × 6 cube of sRGB: hues and greys from black to white. */
  const CUBE: readonly Oklch[] = ["00", "33", "66", "99", "cc", "ff"].flatMap((r, _, steps) =>
    steps.flatMap((g) => steps.map((b) => hexToOklch(`#${r}${g}${b}`))),
  );

  /** `theme` with `color` as one of the person's, and what each use of it draws when reversed. */
  const reversed = (theme: ThemeTokens, color: Oklch) => {
    const own = { ...theme, ownColors: [{ id: "one", name: "One", color }] };
    const [mark, ground] = (["mark", "ground"] as const).map((as) =>
      ownColorOf(own, "one", as, "inverse"),
    );
    if (mark === undefined || ground === undefined) throw new Error("no reversed value");
    return { theme: own, mark, ground };
  };

  /** Whether `color` stands apart from `surfaces` by 3:1, as stored and as a screen draws it. */
  const standsApart = (color: Oklch, surfaces: readonly Oklch[]) =>
    surfaces.every(
      (surface) =>
        contrastRatio(color, surface) >= AA_LARGE &&
        contrastRatio(drawnColor(color), drawnColor(surface)) >= AA_LARGE,
    );

  it("as text, an icon or a border stand apart from all three surfaces, on every built-in theme", () => {
    let fitted = 0;
    for (const preset of THEME_PRESETS) {
      const surfaces = SURFACES.map((role) => inverseColors(preset)[role]);
      for (const color of CUBE) {
        const { theme, mark } = reversed(preset, color);
        const name = `${preset.preset} ${oklchCss(color)}`;
        if (!standsApart(mark, surfaces)) expect.fail(`${name} doesn't stand apart`);
        if (standsApart(color, surfaces)) {
          // One that stands apart already is itself there.
          if (mark !== color) expect.fail(`${name} moved, though it stood apart`);
          continue;
        }
        fitted += 1;
        if (mark.c !== color.c || mark.h !== color.h) expect.fail(`${name} changed its hue`);
        // The warning under a colour in the Theme tab goes with it.
        const issues = ownColorIssues(theme).filter((issue) => issue.palette === "inverse");
        if (issues.length > 0) expect.fail(`${name} still warns`);
      }
    }
    expect(fitted).toBeGreaterThan(1000);
  });

  it("move no further than they have to: the issue's examples", () => {
    const at = (preset: string, hex: string) => {
      const theme = THEME_PRESETS.find((each) => each.preset === preset);
      if (theme === undefined) throw new Error(`no theme ${preset}`);
      const color = hexToOklch(hex);
      return Math.abs(reversed(theme, color).mark.l - color.l);
    };
    for (const [preset, hex] of [
      ["dark", "#e67e22"],
      ["bistro", "#1f6feb"],
      ["linen", "#1f6feb"],
    ] as const) {
      expect(at(preset, hex), preset).toBeGreaterThan(0.01);
      expect(at(preset, hex), preset).toBeLessThan(0.1);
    }
  });

  it("stand apart from Surface where none suits all three, and are as chosen where none suits it", () => {
    const grey = (l: number): Oklch => ({ l, c: 0, h: 0 });
    const withSurfaces = (first: number, second: number, third: number): ThemeTokens => ({
      ...DEFAULT_THEME,
      inverse: {
        ...inverseColors(DEFAULT_THEME),
        "base-100": grey(first),
        "base-200": grey(second),
        "base-300": grey(third),
      },
    });
    // Black, mid-grey and white: whatever stands apart from two of them is lost on the third.
    const apart = withSurfaces(0, 0.6, 1);
    const near = reversed(apart, grey(0.2));
    expect(standsApart(near.mark, [grey(0)])).toBe(true);
    expect(standsApart(near.mark, [grey(0), grey(0.6), grey(1)])).toBe(false);
    // No further than Surface asks: one that reads on it is as chosen.
    expect(reversed(apart, grey(0.62)).mark).toEqual(grey(0.62));

    // A red more vivid than a screen shows is drawn neither dark nor light enough at any lightness.
    const vivid: Oklch = { l: 0.5, c: 0.4, h: 0 };
    const nowhere = reversed(withSurfaces(0.45, 0.45, 0.45), vivid);
    expect(standsApart(vivid, [grey(0.45)])).toBe(false);
    expect(nowhere.mark).toEqual(vivid);
  });

  it("are fitted to Neutral on a theme with no reversed colours of its own", () => {
    const { inverse: _, ...rest } = DEFAULT_THEME;
    const theme: ThemeTokens = rest;
    const { mark } = reversed(theme, { ...theme.colors.neutral, c: 0.05 });
    expect(standsApart(mark, [theme.colors.neutral])).toBe(true);
  });

  it("are as chosen as a background or a gradient's end, wherever one is asked for", () => {
    // A dark blue on a light theme: moved as text there, as reversed sections are dark.
    const navy: Oklch = { l: 0.3, c: 0.12, h: 260 };
    const { theme, mark, ground } = reversed(DEFAULT_THEME, navy);
    expect(mark.l).toBeGreaterThan(navy.l + 0.1);
    expect(ground).toEqual(navy);
    expect(resolveColorRef(theme, "own-one/50", "mark", "inverse")).toEqual({
      color: mark,
      opacity: 0.5,
    });
    expect(resolveColorRef(theme, "own-one/50", "ground", "inverse")).toEqual({
      color: navy,
      opacity: 0.5,
    });
    // What text on one is measured on.
    const band = { colors: "inverse", lookBackground: "own-one" };
    expect(surfaceOf(theme, [band]).background).toEqual(navy);
    expect(
      surfaceOf(theme, [{ ...band, lookGradientDirection: "toRight", lookGradientFrom: "own-one" }])
        .gradient?.[0],
    ).toEqual(navy);
    // What the Header chooses its logo for: the fitted one is light.
    expect(mark.l).toBeGreaterThanOrEqual(0.5);
    expect(darkGroundsOf(theme).inverse).toContain("own-one");
    // What the stylesheet draws: once, with the page's colours, which reversed sections inherit.
    const css = themeCss(theme);
    expect(block(css, PAGE)).toContain(
      `--wf-ground-own-one: ${oklchCss(resolveColorRef(theme, "own-one", "ground", "inverse")?.color ?? mark)};`,
    );
    const inverse = block(css, `[data-theme="${INVERSE_THEME}"]`);
    expect(inverse).toContain(`--wf-color-own-one: ${oklchCss(mark)};`);
    expect(inverse).not.toContain("--wf-ground-own-one");
    expect(block(css, "@theme inline")).toContain(
      "--background-color-own-one: var(--wf-ground-own-one);",
    );
  });

  it("have the same shades as a mark and a ground, on the page and reversed", () => {
    const { theme } = reversed(DEFAULT_THEME, { l: 0.3, c: 0.12, h: 260 });
    const page = resolveColorRef(theme, "own-one-300", "mark");
    for (const as of ["mark", "ground"] as const) {
      expect(resolveColorRef(theme, "own-one-300", as, "inverse")).toEqual(page);
    }
  });
});
