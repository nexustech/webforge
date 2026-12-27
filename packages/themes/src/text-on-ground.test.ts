import {
  GRADIENT_END_DEFAULTS,
  INVERSE_THEME,
  PAGE_PALETTE_CLASS,
  SHADE_STEPS,
  SHADED_ROLES,
  type ThemeTokens,
} from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  AA_TEXT,
  contrastRatio,
  drawnColor,
  oklchToSrgb,
  resolveColorRef,
  shownColors,
  srgbContrast,
} from "./colors.js";
import { THEME_PRESETS, themePreset } from "./presets.js";
import { readableTextColour } from "./surface.js";
import { resolveTextColour, textOnGround } from "./text-on-ground.js";
import { oklchCss, themeCss, themeValuesCss } from "./theme-css.js";

const PALETTES = ["colors", "inverse"] as const;

/** `text`'s least contrast on `refs`, as a screen draws them. */
const least = (
  theme: ThemeTokens,
  refs: readonly string[],
  palette: (typeof PALETTES)[number],
  text = textOnGround(theme, refs, palette),
) => {
  if (text === undefined) throw new Error(`No text colour on ${refs.join(" to ")}`);
  return Math.min(
    ...refs.map((ref) => {
      const ground = resolveColorRef(theme, ref, "ground", palette);
      if (ground === undefined) throw new Error(`No colour is ${ref}`);
      return contrastRatio(drawnColor(text), drawnColor(ground.color));
    }),
  );
};

/** 216 colours, evenly apart. */
const STEPS = ["00", "33", "66", "99", "cc", "ff"];
const HEXES = STEPS.flatMap((r) => STEPS.flatMap((g) => STEPS.map((b) => `[#${r}${g}${b}]`)));
const SHADES = SHADED_ROLES.flatMap((role) => SHADE_STEPS.map((step) => `${role}-${step}`));

const theme = (name: string) => {
  const found = themePreset(name);
  if (found === undefined) throw new Error(`No theme is called ${name}`);
  return found;
};

describe("the text's colour on a colour the theme has none for (#2974)", () => {
  it.each(THEME_PRESETS.map((preset) => [preset.preset, preset] as const))(
    "reads on every shade, and any other colour, in %s, page and Reversed",
    (_, preset) => {
      const failures = PALETTES.flatMap((palette) =>
        [...SHADES, ...HEXES].filter((ref) => least(preset, [ref], palette) < AA_TEXT),
      );
      expect(failures).toEqual([]);
    },
  );

  it.each([90, 80, 70])("reads on a shade or another colour at %i%%, over the page", (opacity) => {
    const failures = THEME_PRESETS.flatMap((preset) =>
      PALETTES.flatMap((palette) => {
        const page = oklchToSrgb(shownColors(preset, palette)["base-100"]);
        return [...SHADES, "[#1f6feb]", "[#e11d48]", "[#16a34a]", "[#78716c]"].filter((ref) => {
          const ground = resolveColorRef(preset, ref, "ground", palette);
          const text = textOnGround(preset, [`${ref}/${opacity}`], palette);
          if (ground === undefined || text === undefined) throw new Error(`No colour is ${ref}`);
          const top = oklchToSrgb(ground.color);
          const mixed = (channel: "r" | "g" | "b") =>
            Math.round((top[channel] * opacity + page[channel] * (100 - opacity)) * 2.55) / 255;
          const behind = { r: mixed("r"), g: mixed("g"), b: mixed("b") };
          return srgbContrast(oklchToSrgb(drawnColor(text)), behind) < AA_TEXT;
        });
      }),
    );
    expect(failures).toEqual([]);
  });

  it("is the theme's Text or Surface colour where one reads, black or white only where not", () => {
    const atelier = theme("atelier");
    const own = PALETTES.flatMap((palette) => {
      const colors = shownColors(atelier, palette);
      return [colors["base-content"], colors["base-100"]];
    });
    expect(own).toContainEqual(textOnGround(atelier, ["primary-100"], "colors"));
    expect(own).toContainEqual(textOnGround(atelier, ["primary-900"], "inverse"));
    // The issue's example: 3.88 and 4.00 with the theme's, 4.63 with white.
    expect(textOnGround(atelier, ["[#1f6feb]"], "colors")).toEqual({ l: 1, c: 0, h: 0 });
  });

  it("reads on the default gradient, and where nothing does is the theme's better one", () => {
    for (const preset of THEME_PRESETS) {
      for (const palette of PALETTES) {
        const ends = Object.values(GRADIENT_END_DEFAULTS);
        expect(least(preset, ends, palette), preset.preset).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
    const studio = theme("studio");
    const [white, black] = ["[#ffffff]", "[#000000]"].map(
      (ref) => resolveColorRef(studio, ref, "ground")?.color,
    );
    if (white === undefined || black === undefined) throw new Error("no colours");
    const surface = { palette: "colors", background: white, gradient: [white, black] } as const;
    expect(readableTextColour(studio, surface, AA_TEXT)).toBeUndefined();
    const { "base-content": text, "base-100": page } = studio.colors;
    expect([text, page]).toContainEqual(textOnGround(studio, ["[#ffffff]", "[#000000]"], "colors"));
  });

  it("is for one of the person's own colours as it's drawn, and none for one that has gone", () => {
    const own = {
      ...theme("studio"),
      ownColors: [{ id: "sky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } }],
    };
    for (const palette of PALETTES) {
      expect(least(own, ["own-sky"], palette)).toBeGreaterThanOrEqual(AA_TEXT);
      expect(textOnGround(own, ["own-gone"], palette)).toBeUndefined();
      expect(textOnGround(own, ["own-sky", "own-gone"], palette)).toBeUndefined();
    }
  });

  it("is what its name resolves to, beside any other colour ref", () => {
    const studio = theme("studio");
    expect(resolveTextColour(studio, "on-primary-300", "inverse")).toEqual({
      color: textOnGround(studio, ["primary-300"], "inverse"),
      opacity: 1,
    });
    expect(resolveTextColour(studio, "on-own-gone", "colors")).toBeUndefined();
    expect(resolveTextColour(studio, "primary/80", "colors")).toEqual(
      resolveColorRef(studio, "primary/80", "mark"),
    );
  });
});

describe("the theme's CSS for it", () => {
  const studio = theme("studio");
  const NAMES = ["on-primary-300", "on-primary--accent"];
  const declared = (palette: (typeof PALETTES)[number]) =>
    [
      ["on-primary-300", ["primary-300"]],
      ["on-primary--accent", ["primary", "accent"]],
    ].map(([name, refs]) => {
      const color = textOnGround(studio, refs as string[], palette);
      if (color === undefined) throw new Error("no colour");
      return `  --wf-${name}: ${oklchCss(color)};`;
    });
  /** What `css` declares under the selector `start` begins with. */
  const under = (css: string, start: string) => {
    const at = css.lastIndexOf(start);
    expect(at, start).toBeGreaterThanOrEqual(0);
    return css.slice(at, css.indexOf("\n}", at));
  };

  it("declares each for the page, Reversed sections and a card in the page's colours", () => {
    for (const [css, card] of [
      [themeCss(studio, { textsOn: NAMES }), `@utility ${PAGE_PALETTE_CLASS} {`],
      [themeValuesCss(studio, NAMES), `.${PAGE_PALETTE_CLASS} {`],
    ] as const) {
      const page = declared("colors").join("\n");
      expect(under(css, `:root, [data-theme="${studio.preset}"] {`)).toContain(page);
      expect(under(css, card)).toContain(page);
      expect(under(css, `[data-theme="${INVERSE_THEME}"] {`)).toContain(
        declared("inverse").join("\n"),
      );
    }
  });

  it("declares none it isn't asked for, nor one of no colour the theme has", () => {
    expect(themeCss(studio)).not.toContain("--wf-on-");
    expect(themeValuesCss(studio, [])).not.toContain("--wf-on-");
    const typed = ["on-own-gone", "on-made-up", "on-primary; color: red"];
    expect(themeCss(studio, { textsOn: typed })).toBe(themeCss(studio));
  });
});
