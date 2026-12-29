import { type Ground, type Oklch, SHADE_STEPS, type ThemeTokens } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { contrastRatio, drawnColor, resolveColorRef, toOklch } from "./colors.js";
import { looksSame, SAME_COLOUR } from "./ground-colours.js";
import { THEME_PRESETS, themePreset } from "./presets.js";
import { PAGE_EVEN_SECTIONS, themeCss, themeShape, themeValuesCss } from "./theme-css.js";

const PALETTES = ["colors", "inverse"] as const;
type Palette = (typeof PALETTES)[number];
const ROLES = ["primary", "secondary", "accent", "neutral"] as const;

const theme = (name: string) => {
  const found = themePreset(name);
  if (found === undefined) throw new Error(`No theme is called ${name}`);
  return found;
};

/** `studio` with colours of its own at these places in OKLab. */
const withOwn = (places: Readonly<Record<string, readonly [number, number, number]>>) => ({
  ...theme("studio"),
  ownColors: Object.entries(places).map(([id, [l, a, b]]) => ({
    id,
    name: id,
    color: toOklch({ l, a, b }) as Oklch,
  })),
});
const same = (tokens: ThemeTokens, fill: Ground, ground: Ground, palette: Palette = "colors") =>
  looksSame(tokens, fill, ground, palette);

describe("whether a button's fill looks like what it's on (#3015)", () => {
  it("does just under the limit, and not just over it", () => {
    const at = (distance: number) => withOwn({ one: [0.6, 0, 0], other: [0.6 + distance, 0, 0] });
    // Drawn on a screen, a grey is within 0.002 of its place.
    const near = at(SAME_COLOUR - 0.004);
    const far = at(SAME_COLOUR + 0.004);
    for (const [fill, ground] of [
      ["own-one", "own-other"],
      ["own-other", "own-one"],
    ] as const) {
      expect(same(near, { on: fill }, { on: ground })).toBe(true);
      expect(same(far, { on: fill }, { on: ground })).toBe(false);
    }
  });

  it("goes by hue as well as lightness, unlike a contrast", () => {
    // Workshop's Brand on its Second accent is 1.02:1, and they look nothing alike.
    expect(same(theme("workshop"), { on: "primary" }, { on: "accent" })).toBe(false);
    // Bistro's are nearly one colour.
    expect(same(theme("bistro"), { on: "primary" }, { on: "accent" })).toBe(true);
  });

  it("is so wherever along a gradient the two meet, and not at its ends alone", () => {
    const tokens = withOwn({
      dark: [0.3, 0, 0],
      middle: [0.6, 0, 0],
      light: [0.9, 0, 0],
      apart: [0.6, 0.15, 0.05],
    });
    const across = { on: "own-dark", to: "own-light" };
    expect(same(tokens, { on: "own-middle" }, across)).toBe(true);
    expect(same(tokens, across, { on: "own-middle" })).toBe(true);
    expect(same(tokens, across, across)).toBe(true);
    expect(same(tokens, { on: "own-apart" }, across)).toBe(false);
    expect(same(tokens, across, { on: "own-apart" })).toBe(false);
  });

  it("measures a see-through colour as it's seen on what's behind it", () => {
    const studio = theme("studio");
    const over = (opacity: number, behind: Ground) => ({ on: `primary/${opacity}`, behind });
    expect(same(studio, { on: "primary" }, over(90, { on: "base-100" }))).toBe(true);
    expect(same(studio, { on: "primary" }, over(20, { on: "base-100" }))).toBe(false);
    expect(same(studio, { on: "primary" }, over(20, { on: "primary" }))).toBe(true);
    expect(same(studio, { on: "primary" }, { on: "primary/90", behind: "picture" })).toBe(false);
    expect(same(studio, { on: "primary" }, { on: "own-gone" })).toBe(false);
  });

  it.each(THEME_PRESETS.map((preset) => [preset.preset, preset] as const))(
    "is so for every colour on itself in %s, and wherever it is, the button's words are 3:1 or more",
    (_, preset) => {
      const grounds = [
        ...ROLES,
        ...ROLES.flatMap((r) => SHADE_STEPS.map((step) => `${r}-${step}`)),
      ];
      const colour = (ref: string, palette: Palette) => {
        const found = resolveColorRef(preset, ref, "ground", palette)?.color;
        if (found === undefined) throw new Error(`No colour is ${ref}`);
        return drawnColor(found);
      };
      for (const palette of PALETTES) {
        for (const fill of ["primary", "secondary"] as const) {
          expect(same(preset, { on: fill }, { on: fill }, palette)).toBe(true);
          const words = colour(`${fill}-content`, palette);
          for (const ground of grounds) {
            if (!same(preset, { on: fill }, { on: ground }, palette)) continue;
            const edge = contrastRatio(words, colour(ground, palette));
            expect(edge, `${fill} on ${ground}, ${palette}`).toBeGreaterThanOrEqual(3);
          }
        }
      }
    },
  );
});

describe("the edges a theme's stylesheet gives (#3015)", () => {
  /** What `name` is declared as, in order: the page's, then a Reversed section's, and so on. */
  const declared = (css: string, name: string) =>
    [...css.matchAll(new RegExp(`--wf-${name}: ([^;]+);`, "g"))].map((match) => match[1]);
  const NAMES = ["edge-main--at--primary", "edge-main--at--neutral", "edge-main--at--accent"];
  const LINE = "currentColor";
  const NONE = "initial";

  it("are a line where the two look the same, and none where not, wherever the colours change", () => {
    const studio = theme("studio");
    for (const css of [
      themeCss(studio, { textsOn: NAMES }),
      themeValuesCss(studio, { textsOn: NAMES }),
    ]) {
      expect(declared(css, "edge-main--at--primary")).toEqual([LINE, LINE, LINE]);
      expect(declared(css, "edge-main--at--neutral")).toEqual([NONE, NONE, NONE]);
    }
    const [atBistro] = declared(themeCss(theme("bistro"), { textsOn: NAMES }), NAMES[2] ?? "");
    expect(atBistro).toBe(LINE);
  });

  it("are none for the main buttons of a theme that draws them without a fill, unless set to Filled", () => {
    const names = ["edge-main--at--primary", "edge-primary--at--primary"];
    const outlined = THEME_PRESETS.filter(({ buttons }) => buttons.style !== "filled");
    expect(outlined.length).toBeGreaterThan(2);
    for (const preset of outlined) {
      const css = themeCss(preset, { textsOn: names });
      expect(declared(css, "edge-main--at--primary")).toEqual([NONE, NONE, NONE]);
      expect(declared(css, "edge-primary--at--primary")).toEqual([LINE, LINE, LINE]);
    }
  });

  it("leave a border that the site's own stylesheet gives a button, which one marked to win would not", () => {
    const studio = theme("studio");
    const alike = { ...studio, colors: { ...studio.colors, neutral: studio.colors.primary } };
    const css = themeCss(alike, { textsOn: NAMES });
    const lines = css
      .split("\n")
      .filter((line) => /border-color: var\(--wf-(?:band-)?edge/.test(line));
    expect(lines).toHaveLength(2);
    expect(lines.join("\n")).not.toContain("!important");
    // In a layer, as every rule of the site's own stylesheet, in none, wins over that.
    expect(css).toMatch(/@layer utilities \{\n {2}@media not print \{\n {4}:where\(\.bg-neutral/);
  });

  it("are worked out again in the sections a theme stripes", () => {
    const name = "edge-secondary--at--primary-o20--over--section";
    const striped = { ...theme("studio"), sections: { rhythm: "alternating" as const } };
    const even = themeCss(striped, { textsOn: [name, "edge-main--at--primary"] })
      .split(PAGE_EVEN_SECTIONS)
      .slice(1)
      .join("");
    expect(declared(even, name)).toEqual([NONE]);
    expect(declared(even, "edge-main--at--primary")).toEqual([]);
  });

  it("are on a dark band of a component's own only in a theme whose Brand looks like its Neutral", () => {
    for (const preset of THEME_PRESETS) {
      expect(themeCss(preset), preset.preset).not.toContain("wf-band-edge");
    }
    const studio = theme("studio");
    const alike = { ...studio, colors: { ...studio.colors, neutral: studio.colors.primary } };
    for (const css of [themeCss(alike), themeValuesCss(alike, {})]) {
      expect(declared(css, "band-edge").at(0)).toBe(LINE);
      expect(css).toContain(".bg-neutral .btn-primary:not(");
    }
    // The shape two themes share has none, as it's their colours that decide.
    expect(themeCss(themeShape(alike))).not.toContain("wf-band-edge");
    // One on a Background over the band goes by that, not the band.
    // On one device alone, its own edge does (`max-md:wf-edge`), as this weighs nothing.
    expect(themeCss(alike)).toMatch(
      / {4}:where\(\.bg-neutral \.btn-primary:not\([^)]*, \.wf-on-ground\)\) \{/,
    );
    const outlined = { ...alike, buttons: { ...alike.buttons, style: "outline" as const } };
    expect(themeCss(outlined)).toContain(".bg-neutral .btn-primary.wf-filled:not(");
  });
});
