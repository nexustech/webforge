import {
  GRADIENT_END_DEFAULTS,
  type Ground,
  INVERSE_THEME,
  PAGE_PALETTE_CLASS,
  SHADE_STEPS,
  SHADED_ROLES,
  type ThemeTokens,
  textOnName,
} from "@webforge/model";
import { describe, expect, it } from "vitest";
import { AA_TEXT, contrastRatio, drawnColor, resolveColorRef, shownColors } from "./colors.js";
import { contrastOn, readableTextColour, seenBehind } from "./ground-colours.js";
import { THEME_PRESETS, themePreset } from "./presets.js";
import { labelOnGround, resolveTextColour, textItHas, textOnGround } from "./text-on-ground.js";
import { oklchCss, PAGE_EVEN_SECTIONS, themeCss, themeValuesCss } from "./theme-css.js";

const PALETTES = ["colors", "inverse"] as const;

/** The ground colour refs make: one, or a gradient's two ends. */
const groundOf = ([on = "", to]: readonly string[]): Ground => ({
  on,
  ...(to === undefined ? {} : { to }),
});

/** `text`'s least contrast on `refs`, as a screen draws them. */
const least = (
  theme: ThemeTokens,
  refs: readonly string[],
  palette: (typeof PALETTES)[number],
  text = textOnGround(theme, groundOf(refs), palette),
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

  it("is the theme's Text or Surface colour where one reads, black or white only where not", () => {
    const atelier = theme("atelier");
    const own = PALETTES.flatMap((palette) => {
      const colors = shownColors(atelier, palette);
      return [colors["base-content"], colors["base-100"]];
    });
    expect(own).toContainEqual(textOnGround(atelier, groundOf(["primary-100"]), "colors"));
    expect(own).toContainEqual(textOnGround(atelier, groundOf(["primary-900"]), "inverse"));
    // The issue's example: 3.88 and 4.00 with the theme's, 4.63 with white.
    expect(textOnGround(atelier, groundOf(["[#1f6feb]"]), "colors")).toEqual({ l: 1, c: 0, h: 0 });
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
    const behind = { palette: "colors", colours: [white, black] } as const;
    expect(readableTextColour(studio, behind, AA_TEXT)).toBeUndefined();
    const { "base-content": text, "base-100": page } = studio.colors;
    expect([text, page]).toContainEqual(
      textOnGround(studio, groundOf(["[#ffffff]", "[#000000]"]), "colors"),
    );
  });

  it("is for one of the person's own colours as it's drawn, and none for one that has gone", () => {
    const own = {
      ...theme("studio"),
      ownColors: [{ id: "sky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } }],
    };
    for (const palette of PALETTES) {
      expect(least(own, ["own-sky"], palette)).toBeGreaterThanOrEqual(AA_TEXT);
      expect(textOnGround(own, groundOf(["own-gone"]), palette)).toBeUndefined();
      expect(textOnGround(own, groundOf(["own-sky", "own-gone"]), palette)).toBeUndefined();
    }
  });

  it("is what its name resolves to, beside any other colour ref", () => {
    const studio = theme("studio");
    expect(
      resolveTextColour(studio, { text: "on-primary-300", on: "primary-300" }, "inverse"),
    ).toEqual({
      color: textOnGround(studio, groundOf(["primary-300"]), "inverse"),
      opacity: 1,
    });
    expect(
      resolveTextColour(studio, { text: "on-own-gone", on: "own-gone" }, "colors"),
    ).toBeUndefined();
    expect(resolveTextColour(studio, { text: "primary/80", on: "base-100" }, "colors")).toEqual(
      resolveColorRef(studio, "primary/80", "mark"),
    );
  });
});

describe("the text's colour on a see-through Background (#3017)", () => {
  it("keeps the text it has on a gradient nothing reads on, where the theme's is worse", () => {
    const studio = theme("studio");
    const ends = { on: "[#ffffff]/90", to: "[#000000]/90", behind: { on: "base-100" } };
    // A mid grey, better on both ends than any light or dark colour, though short of 4.5:1.
    const grey = resolveColorRef(studio, "[#767676]", "mark")?.color;
    expect(grey).toBeDefined();
    expect(textOnGround(studio, { ...ends, from: "[#767676]" }, "colors")).toEqual(grey);
  });

  const PAGE: Ground = { on: "base-100" };
  const SECTION: Ground = { on: "base-100", surface: "section" };
  const STRIPE: Ground = { on: "base-100", surface: "stripe" };
  const ROLES = ["primary", "secondary", "accent", "neutral"] as const;
  const FAINT = [10, 20, 30, 40, 50, 60];
  const STRONG = [70, 80, 90];
  type Case = { readonly ground: Ground; readonly palette: (typeof PALETTES)[number] };

  /** What's behind a Background: a section's own, an element's, and one inside another. */
  const behindIn = (palette: Case["palette"]): readonly NonNullable<Ground["behind"]>[] =>
    palette === "inverse"
      ? ["otherPalette", PAGE, { on: "primary" }]
      : [PAGE, SECTION, STRIPE, { on: "accent" }, { on: "neutral" }];
  const casesOf = (colour: string, from: string, opacities: readonly number[]): Case[] =>
    PALETTES.flatMap((palette) =>
      behindIn(palette).flatMap((behind) =>
        opacities.map((opacity) => ({
          palette,
          ground: { on: `${colour}/${opacity}`, from, behind },
        })),
      ),
    );
  const ratioOf = (
    preset: ThemeTokens,
    { ground, palette }: Case,
    text = textOnGround(preset, ground, palette),
  ) => {
    const seen = seenBehind(preset, ground, palette);
    if (seen === undefined || text === undefined) throw new Error(`Nothing on ${ground.on}`);
    return contrastOn({ colours: seen.colours.map(drawnColor) }, drawnColor(text));
  };
  const roleOf = (preset: ThemeTokens, role: string, palette: Case["palette"]) => {
    const found = resolveColorRef(preset, role, "mark", palette)?.color;
    if (found === undefined) throw new Error(`No colour is ${role}`);
    return found;
  };

  it.each(THEME_PRESETS.map((preset) => [preset.preset, preset] as const))(
    "reads on each colour and shade at every opacity, over whatever is behind, in %s",
    (_, preset) => {
      const cases = [
        ...ROLES.flatMap((role) => casesOf(role, "base-content", FAINT)),
        ...ROLES.flatMap((role) => casesOf(role, `${role}-content`, STRONG)),
        ...["primary-200", "accent-800", "[#1f6feb]"].flatMap((colour) =>
          casesOf(colour, "base-content", [...FAINT, ...STRONG]),
        ),
      ];
      expect(cases.length).toBe(4 * 8 * 9 + 3 * 8 * 9);
      expect(cases.filter((each) => ratioOf(preset, each) < AA_TEXT)).toEqual([]);
    },
  );

  it("changes only text that can't be read, and is what the text has anyway wherever that can", () => {
    let [kept, changed] = [0, 0];
    for (const preset of THEME_PRESETS) {
      for (const role of ROLES) {
        for (const [from, opacities] of [
          ["base-content", FAINT],
          [`${role}-content`, STRONG],
        ] as const) {
          for (const each of casesOf(role, from, opacities)) {
            const has = roleOf(preset, from, each.palette);
            const reads = ratioOf(preset, each, has) >= AA_TEXT;
            const text = textOnGround(preset, each.ground, each.palette);
            if (reads) kept += 1;
            else changed += 1;
            if (reads) expect(text).toEqual(has);
            else expect(text).not.toEqual(has);
          }
        }
      }
    }
    // Both happen, so neither half of the check is empty.
    expect(kept).toBeGreaterThan(1000);
    expect(changed).toBeGreaterThan(100);
  });

  it("starts from the text of what's behind it where it names none", () => {
    const studio = theme("studio");
    const behind: Ground = { on: "primary-900" };
    const inside = textOnGround(studio, { on: "accent/10", behind }, "colors");
    expect(inside).toEqual(textOnGround(studio, behind, "colors"));
  });

  it("isn't known over a picture, nor on a colour the theme lacks", () => {
    const studio = theme("studio");
    const from = "base-content";
    expect(textOnGround(studio, { on: "primary/20", from, behind: "picture" }, "colors")).toBe(
      undefined,
    );
    expect(labelOnGround(studio, { on: "own-gone/20", from, behind: PAGE }, "colors")).toBe(
      undefined,
    );
  });

  it("gives a hovered button's label the pair of the text it has, else what's seen there", () => {
    const studio = theme("studio");
    const faint: Ground = { on: "primary/10", from: "base-content", behind: PAGE };
    expect(labelOnGround(studio, faint, "colors")).toEqual(roleOf(studio, "base-100", "colors"));
    const strong: Ground = { on: "neutral/90", from: "neutral-content", behind: PAGE };
    expect(labelOnGround(studio, strong, "colors")).toEqual(roleOf(studio, "neutral", "colors"));
    // The page's text can't be read there, so it's another, and the fill's label is what it's on.
    const dark: Ground = { on: "neutral/90", from: "base-content", behind: PAGE };
    expect(labelOnGround(studio, dark, "colors")).toEqual(
      seenBehind(studio, dark, "colors")?.colours[0],
    );
    for (const preset of THEME_PRESETS) {
      for (const each of ROLES.flatMap((role) => casesOf(role, "base-content", [20, 60, 80]))) {
        const label = labelOnGround(preset, each.ground, each.palette);
        const text = textOnGround(preset, each.ground, each.palette);
        if (label === undefined || text === undefined) throw new Error("no colour");
        expect(contrastRatio(drawnColor(label), drawnColor(text))).toBeGreaterThanOrEqual(4.4);
      }
    }
  });

  it("says what a rule moved to the stylesheet has in its place, where the text is as it was", () => {
    const studio = theme("studio");
    const has = (ground: Ground, even = false) =>
      textItHas(studio, textOnName(ground) ?? "", "colors", even);
    expect(has({ on: "primary/10", from: "base-content", behind: SECTION })).toBe("around");
    expect(has({ on: "neutral/90", from: "neutral-content", behind: SECTION }, true)).toBe(
      "neutral-content",
    );
    expect(has({ on: "neutral/90", from: "base-content", behind: SECTION })).toBe(undefined);
    expect(has({ on: "primary-300" })).toBe(undefined);
  });

  it("is worked out again in the sections a theme stripes, and only there", () => {
    const name = "on-accent-800-o80--from--base-content--over--section";
    const other = "on-accent-800-o80--from--base-content--over--base-100";
    const canvas = ".zone > :nth-child(even)";
    const studio = theme("studio");
    const options = { textsOn: [name, other], evenSections: [canvas] };
    for (const css of [themeCss(studio, options), themeValuesCss(studio, options)]) {
      for (const selector of [PAGE_EVEN_SECTIONS, canvas]) {
        const at = css.lastIndexOf(`${selector}:not([data-theme]) {`);
        const rule = css.slice(at, css.indexOf("}", at));
        expect(rule).toContain(`--wf-${name}: `);
        expect(rule).not.toContain(other);
      }
    }
    const flat = { ...studio, sections: { ...studio.sections, rhythm: "plain" as const } };
    expect(themeValuesCss(flat, options)).not.toContain(canvas);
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
      const color = textOnGround(studio, groundOf(refs as string[]), palette);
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
      [themeValuesCss(studio, { textsOn: NAMES }), `.${PAGE_PALETTE_CLASS} {`],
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
    expect(themeValuesCss(studio, {})).not.toContain("--wf-on-");
    const typed = ["on-own-gone", "on-made-up", "on-primary; color: red"];
    expect(themeCss(studio, { textsOn: typed })).toBe(themeCss(studio));
  });
});
