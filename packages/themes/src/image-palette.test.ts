import { DEFAULT_THEME, type Oklch, type ThemeTokens } from "@webforge/model";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  AA_LARGE,
  AA_TEXT,
  contrastRatio,
  drawnColor,
  hexOf,
  hexToOklch,
  inverseColors,
  SURFACES,
} from "./colors.js";
import { contrastIssues } from "./contrast.js";
import {
  brandedTheme,
  brandFromImage,
  type ImageColour,
  imageColours,
  reversedBrand,
} from "./image-palette.js";
import { THEME_PRESETS, themePreset } from "./presets.js";

/** RGBA pixels: `count` of each `[r, g, b, a]`, in order. */
function pixels(
  ...runs: readonly (readonly [readonly [number, number, number, number], number])[]
) {
  return Uint8ClampedArray.from(
    runs.flatMap(([pixel, count]) => Array.from({ length: count }, () => pixel).flat()),
  );
}

const RED = [220, 30, 40, 255] as const;
const BLUE = [20, 60, 200, 255] as const;
const WHITE = [255, 255, 255, 255] as const;
const CLEAR = [0, 0, 0, 0] as const;

const near = (a: Oklch, b: Oklch) => Math.abs(a.l - b.l) < 0.02 && Math.abs(a.c - b.c) < 0.02;

describe("an image's main colours (PG-2)", () => {
  it("finds its colours, the commonest first, leaving clear pixels out", () => {
    const colours = imageColours(pixels([RED, 60], [BLUE, 30], [CLEAR, 500]), 2);

    expect(colours.map((colour) => colour.share)).toEqual([60 / 90, 30 / 90]);
    expect(near(colours[0]?.color as Oklch, hexToOklch("#dc1e28"))).toBe(true);
    expect(near(colours[1]?.color as Oklch, hexToOklch("#143cc8"))).toBe(true);
  });

  it("has none for an image that is all clear, and gives the same colours every time", () => {
    expect(imageColours(pixels([CLEAR, 10]))).toEqual([]);
    const image = pixels([RED, 7], [BLUE, 11], [WHITE, 5]);
    expect(imageColours(image)).toEqual(imageColours(image));
  });
});

/** The brand colours' pairs, and what each needs, as the theme's contrast check measures them. */
const BRAND_PAIRS = [
  ...SURFACES.flatMap((surface) => [
    ["primary", surface, AA_TEXT] as const,
    ["secondary", surface, AA_LARGE] as const,
    ["accent", surface, AA_LARGE] as const,
  ]),
  ["primary-content", "primary", AA_TEXT],
  ["secondary-content", "secondary", AA_TEXT],
  ["accent-content", "accent", AA_TEXT],
] as const;

/** The pairs of `palette`'s brand colours that are hard to read, as stored or as a screen draws them. */
const hardToRead = (palette: ThemeTokens["colors"]) =>
  BRAND_PAIRS.filter(
    ([foreground, background, needed]) =>
      contrastRatio(palette[foreground], palette[background]) < needed ||
      contrastRatio(drawnColor(palette[foreground]), drawnColor(palette[background])) < needed,
  ).map(([foreground, background]) => `${foreground} on ${background}`);

/** `theme` with the brand colours one `color`, or an image's colours, give it. */
const brandedWith = (theme: ThemeTokens, colours: Oklch | readonly ImageColour[]) =>
  brandedTheme(
    theme,
    brandFromImage("l" in colours ? [{ color: colours, share: 1 }] : colours, theme) ?? never(),
  );

const colour = fc.record({
  l: fc.double({ min: 0, max: 1, noNaN: true }),
  c: fc.double({ min: 0, max: 0.3, noNaN: true }),
  h: fc.double({ min: 0, max: 359.9, noNaN: true }),
});

/** An image's main colours, any at all. */
const imageOf = fc.array(
  fc.record({ color: colour, share: fc.double({ min: 0.01, max: 1, noNaN: true }) }),
  { minLength: 1, maxLength: 6 },
);

const BLUE_BRAND = hexToOklch("#1f6feb");

/** Light with these as Surface, Second and Third surface. */
const withSurfaces = (first: Oklch, second: Oklch, third: Oklch): ThemeTokens => ({
  ...DEFAULT_THEME,
  colors: { ...DEFAULT_THEME.colors, "base-100": first, "base-200": second, "base-300": third },
});

/** Light with all three surfaces `page`'s colour. */
const flatPage = (page: Oklch) => withSurfaces(page, page, page);

describe("brand colours from an image (PG-2, F-DS-7)", () => {
  it("takes the commonest colourful colour as Brand, and others of different hues as accents", () => {
    const proposal = brandFromImage(
      imageColours(pixels([WHITE, 50], [RED, 30], [BLUE, 20])),
      DEFAULT_THEME,
    );

    // Brand stays red, Accent blue: each darkened only as far as the page needs.
    expect(Math.abs((proposal?.primary.h ?? 0) - hexToOklch("#dc1e28").h)).toBeLessThan(3);
    expect(Math.abs((proposal?.secondary.h ?? 0) - hexToOklch("#143cc8").h)).toBeLessThan(3);
    expect(hardToRead({ ...DEFAULT_THEME.colors, ...proposal })).toEqual([]);
  });

  it("turns a one-colour logo's hue for the accents", () => {
    const proposal = brandFromImage(imageColours(pixels([RED, 10], [CLEAR, 10])), DEFAULT_THEME);
    const hue = proposal?.primary.h ?? 0;

    expect(Math.round(((proposal?.secondary.h ?? 0) - hue + 360) % 360)).toBe(120);
    expect(Math.round(((proposal?.accent.h ?? 0) - hue + 360) % 360)).toBe(240);
  });

  it("proposes nothing for an image with no colours", () => {
    expect(brandFromImage([], DEFAULT_THEME)).toBeUndefined();
  });

  it("always read on every surface with their text, on any built-in theme and its reversed sections", () => {
    fc.assert(
      fc.property(imageOf, fc.constantFrom(...THEME_PRESETS), (colours, theme) => {
        const branded = brandedWith(theme, colours);
        expect(hardToRead(branded.colors)).toEqual([]);
        expect(hardToRead(inverseColors(branded))).toEqual([]);
      }),
    );
  });

  it("leave no built-in theme a pair that is hard to read, whatever colour is given (#2893)", () => {
    const given = [0, 0.25, 0.4, 0.55, 0.7, 0.85, 1].flatMap((l) => [
      { l, c: 0, h: 0 },
      ...[0.05, 0.2].flatMap((c) => [0, 90, 180, 270].map((h) => ({ l, c, h }))),
    ]);
    const failing = THEME_PRESETS.flatMap((theme) =>
      given.flatMap((color) => {
        const branded = brandedWith(theme, color);
        const pairs = [
          ...contrastIssues(branded).map((issue) => `${issue.foreground} on ${issue.background}`),
          ...hardToRead(branded.colors),
          ...hardToRead(inverseColors(branded)),
        ];
        return pairs.length === 0 ? [] : [`${theme.preset} ${hexOf(color)}: ${pairs.join(", ")}`];
      }),
    );
    expect(failing).toEqual([]);
  });

  it("keep a colour that reads already exactly as it was given", () => {
    const red = hexToOklch("#c0392b");
    const orange = hexToOklch("#e67e22");
    expect(brandedWith(DEFAULT_THEME, red).colors.primary).toEqual(red);
    expect(brandedWith(themePreset("dark") ?? never(), orange).colors.primary).toEqual(orange);
  });

  it("read on Surface when someone's own surfaces are too far apart to suit all three (#2893)", () => {
    // White, and a Third surface darker than mid grey: no colour has 4.5:1 on both.
    const apart = withSurfaces(
      { l: 1, c: 0, h: 0 },
      { l: 0.98, c: 0, h: 0 },
      { l: 0.45, c: 0, h: 0 },
    );
    const hard = hardToRead(brandedWith(apart, BLUE_BRAND).colors);
    expect(hard).toContain("primary on base-300");
    expect(hard.filter((pair) => !pair.endsWith("base-300"))).toEqual([]);
  });

  it("are black or white, never the page's own colour, when no shade of a colour will do (#2893)", () => {
    // More vivid than a screen shows, on each grey and some strong colours: every shade is clipped.
    const vivid = [0, 60, 120, 180, 240, 300].map((h) => ({ l: 0.5, c: 0.4, h }));
    const pages = [
      ...Array.from({ length: 21 }, (_, at): Oklch => ({ l: at / 20, c: 0, h: 0 })),
      ...["#ff0000", "#00a050", "#0066ff"].map(hexToOklch),
    ];
    let ends = 0;
    for (const page of pages) {
      for (const color of vivid) {
        const { colors } = brandedWith(flatPage(page), color);
        expect(contrastRatio(colors.primary, page), hexOf(page)).toBeGreaterThanOrEqual(AA_LARGE);
        expect(
          contrastRatio(colors["primary-content"], colors.primary),
          hexOf(page),
        ).toBeGreaterThanOrEqual(AA_TEXT);
        if (colors.primary.c === 0) ends += 1;
      }
    }
    // Some of these do come to it.
    expect(ends).toBeGreaterThan(0);
  });

  it("stand out from a flat mid-grey page where a vivid colour can't be read as text (#2893)", () => {
    for (const hex of ["#ff0000", "#0066ff", "#cc00cc"]) {
      const { colors } = brandedWith(flatPage({ l: 0.55, c: 0, h: 0 }), hexToOklch(hex));
      const onPage = contrastRatio(colors.primary, colors["base-100"]);
      expect(onPage, hex).toBeLessThan(AA_TEXT);
      // Still as large text needs, so its button never has the page's own colour.
      expect(onPage, hex).toBeGreaterThanOrEqual(AA_LARGE);
      expect(
        hardToRead(colors).filter((pair) => pair.includes("-content")),
        hex,
      ).toEqual([]);
    }
  });
});

describe("reversed sections' brand colours from an image (#462 review)", () => {
  it("keep the proposal's hues, readable on the reversed surfaces, with their text", () => {
    fc.assert(
      fc.property(imageOf, (colours) => {
        const proposal = brandFromImage(colours, DEFAULT_THEME) ?? never();
        const reversed = reversedBrand(proposal, DEFAULT_THEME) ?? never();
        expect(hardToRead({ ...inverseColors(DEFAULT_THEME), ...reversed })).toEqual([]);
        expect(reversed.secondary.h).toBeCloseTo(proposal.secondary.h);
      }),
    );
  });

  it("are none for a theme without reversed colours of its own", () => {
    const { inverse: _none, ...plain } = DEFAULT_THEME;
    const proposal = brandFromImage([{ color: hexToOklch("#dc1e28"), share: 1 }], plain) ?? never();

    expect(reversedBrand(proposal, plain)).toBeUndefined();
  });
});

function never(): never {
  throw new Error("expected a proposal");
}

describe("a theme with brand colours (PG-2, 3.11b)", () => {
  it("gives every preset's reversed sections the brand hues, and a theme without them none (#593 review)", () => {
    const red: Oklch = { l: 0.55, c: 0.2, h: 25 };
    for (const theme of THEME_PRESETS) {
      const proposal = brandFromImage([{ color: red, share: 1 }], theme) ?? never();
      const branded = brandedTheme(theme, proposal);
      // A theme's reversed colours are all there or none (the model's schema), so reversedBrand
      // gives them whenever the theme has them: no brand role keeps the old hue.
      expect(branded.inverse === undefined).toBe(theme.inverse === undefined);
      for (const role of ["primary", "secondary", "accent"] as const) {
        if (branded.inverse === undefined) continue;
        const hue = branded.inverse[role].h;
        expect(Math.abs(hue - proposal[role].h) % 360, `${theme.preset} ${role}`).toBeLessThan(1);
      }
    }
    const { inverse: _inverse, ...plain } = DEFAULT_THEME;
    expect(
      brandedTheme(plain, brandFromImage([{ color: red, share: 1 }], plain) ?? never()),
    ).not.toHaveProperty("inverse");
  });

  it("sets Brand, Accent and Second accent with their text, reversed sections following, in a new theme", () => {
    const theme = themePreset("dark") ?? DEFAULT_THEME;
    const before = JSON.stringify(theme);
    const red: Oklch = { l: 0.55, c: 0.2, h: 25 };
    const proposal = brandFromImage([{ color: red, share: 1 }], theme);
    if (proposal === undefined) throw new Error("no proposal");

    const branded = brandedTheme(theme, proposal);

    expect(JSON.stringify(theme)).toBe(before);
    for (const role of ["primary", "primary-content", "secondary", "accent-content"] as const) {
      expect(branded.colors[role]).toEqual(proposal[role]);
    }
    expect(branded.colors["base-100"]).toEqual(theme.colors["base-100"]);
    const reversed = reversedBrand(proposal, theme);
    if (theme.inverse !== undefined) expect(branded.inverse?.primary).toEqual(reversed?.primary);
    expect(
      contrastRatio(branded.colors["primary-content"], branded.colors.primary),
    ).toBeGreaterThanOrEqual(AA_TEXT);
  });
});
