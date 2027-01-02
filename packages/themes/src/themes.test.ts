import {
  CARD_TURN_COLORS,
  COLOR_ROLES,
  DEFAULT_THEME,
  INVERSE_THEME,
  type Oklch,
  PAGE_PALETTE_CLASS,
  PICTURE_PLACE_CLASS,
  PICTURE_ROW_CLASS,
  PICTURE_ROWS_CLASS,
  PICTURE_ROWS_RIGHT_CLASS,
  SHADE_STEPS,
  type ThemeTokens,
  TURNED_CARD_CLASS,
  themeTokensSchema,
} from "@webforge/model";
import fc from "fast-check";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import {
  AA_LARGE,
  AA_TEXT,
  contrastRatio,
  hexOf,
  hexToOklch,
  inverseColors,
  nearestColour,
  oklchToSrgb,
  resolveColorRef,
  shadeOf,
} from "./colors.js";
import { contrastIssues, nearestReadable, readableShade } from "./contrast.js";
import {
  CURATED_BATCHES,
  CURATED_THEMES,
  CURATED_THEMES_A,
  CURATED_THEMES_B,
  CURATED_THEMES_C,
} from "./curated/index.js";
import { FONT_CATALOGUE, FONT_PAIRINGS } from "./fonts/catalogue.js";
import { THEME_PRESETS, themePreset } from "./presets.js";
import {
  oklchCss,
  PAGE_EVEN_SECTIONS,
  radiusCss,
  shadowCss,
  themeCss,
  themeValuesCss,
} from "./theme-css.js";

const BLACK: Oklch = { l: 0, c: 0, h: 0 };
const WHITE: Oklch = { l: 1, c: 0, h: 0 };
const { inverse: _inverse, ...withoutInverse } = DEFAULT_THEME;

const color = fc.record({
  l: fc.double({ min: 0, max: 1, noNaN: true }),
  c: fc.double({ min: 0, max: 0.4, noNaN: true }),
  h: fc.double({ min: 0, max: 360, noNaN: true }),
});

describe("colours (2.1)", () => {
  it("convert to sRGB as screens show them", () => {
    const white = oklchToSrgb(WHITE);
    const black = oklchToSrgb(BLACK);
    for (const channel of ["r", "g", "b"] as const) {
      expect(white[channel]).toBeCloseTo(1, 6);
      expect(black[channel]).toBeCloseTo(0, 6);
    }
    // #767676 is OKLCH lightness 0.5658.
    expect(oklchToSrgb({ l: 0.5658, c: 0, h: 0 }).r * 255).toBeCloseTo(118, 0);
  });

  it("give WCAG's ratios: 21 for black on white, 4.54 for #767676 on white, 1 on itself", () => {
    expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 1);
    expect(contrastRatio(WHITE, BLACK)).toBeCloseTo(21, 1);
    expect(contrastRatio({ l: 0.5658, c: 0, h: 0 }, WHITE)).toBeCloseTo(4.54, 1);
    expect(contrastRatio(DEFAULT_THEME.colors.primary, DEFAULT_THEME.colors.primary)).toBe(1);
  });

  it("lay a see-through foreground over its background first", () => {
    // Black at 0% on white is white: no contrast; at 50% it's a mid grey.
    expect(contrastRatio(BLACK, WHITE, 0)).toBe(1);
    const half = contrastRatio(BLACK, WHITE, 0.5);
    expect(half).toBeGreaterThan(3);
    expect(half).toBeLessThan(contrastRatio(BLACK, WHITE));
  });

  it("are always between 1 and 21", () => {
    fc.assert(
      fc.property(color, color, fc.double({ min: 0, max: 1, noNaN: true }), (a, b, opacity) => {
        const ratio = contrastRatio(a, b, opacity);
        return ratio >= 1 && ratio <= 21.01;
      }),
    );
  });

  it("make shades from light to dark, keeping the hue", () => {
    const shades = SHADE_STEPS.map((step) => shadeOf(DEFAULT_THEME.colors.primary, step));

    expect(shades.map((shade) => shade.h)).toEqual(
      SHADE_STEPS.map(() => DEFAULT_THEME.colors.primary.h),
    );
    for (const [index, shade] of shades.entries()) {
      const next = shades[index + 1];
      if (next !== undefined) expect(next.l).toBeLessThan(shade.l);
    }
  });
});

describe("colour refs with a theme (2.1)", () => {
  const theme: ThemeTokens = DEFAULT_THEME;

  it("show a role, a shade, an opacity and a field's own hex colour", () => {
    expect(resolveColorRef(theme, "primary", "mark")).toEqual({
      color: DEFAULT_THEME.colors.primary,
      opacity: 1,
    });
    expect(resolveColorRef(theme, "primary-300/80", "mark")).toEqual({
      color: shadeOf(DEFAULT_THEME.colors.primary, 300),
      opacity: 0.8,
    });
    // In an inverse section, the role's own colour there; a hex colour stays as it is.
    expect(resolveColorRef(theme, "base-100", "mark", "inverse")?.color).toEqual(
      DEFAULT_THEME.inverse?.["base-100"],
    );
    const hex = resolveColorRef(theme, "[#1F6FEB]/50", "mark", "inverse");
    expect(hex?.opacity).toBe(0.5);
    expect(hex?.color).toEqual(hexToOklch("#1f6feb"));
  });

  it("read hex colours as OKLCH, and back to the same sRGB", () => {
    expect(hexToOklch("#ffffff").l).toBeCloseTo(1, 5);
    expect(hexToOklch("#000000")).toEqual({ l: 0, c: 0, h: 0 });
    for (const hex of ["#1f6feb", "#ff0000", "#00ff00", "#767676", "#e5c07b"]) {
      const { r, g, b } = oklchToSrgb(hexToOklch(hex));
      const back = [r, g, b].map((value) => Math.round(value * 255));
      expect(back).toEqual([1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)));
    }
    // #767676 on white is the classic 4.54:1.
    expect(contrastRatio(hexToOklch("#767676"), WHITE)).toBeCloseTo(4.54, 2);
  });

  it("show nothing for a ref that isn't one", () => {
    expect(resolveColorRef(theme, "brand", "mark")).toBeUndefined();
    expect(resolveColorRef(theme, "custom-sky", "mark")).toBeUndefined();
    expect(resolveColorRef(theme, "[#fff]", "mark")).toBeUndefined();
  });

  it("fall back to neutral for inverse sections in a theme without their colours", () => {
    const inverse = inverseColors(withoutInverse);

    expect(inverse["base-100"]).toEqual(DEFAULT_THEME.colors.neutral);
    expect(inverse["base-content"]).toEqual(DEFAULT_THEME.colors["neutral-content"]);
    expect(inverse.primary).toEqual(DEFAULT_THEME.colors.primary);
  });
});

describe("nearestColour (TC-4, #1222)", () => {
  const sky = { id: "sky", color: { l: 0.7, c: 0.12, h: 230 } };
  const brick = { id: "brick", color: { l: 0.5, c: 0.16, h: 30 } };
  const fern = { id: "fern", color: { l: 0.58, c: 0.13, h: 145 } };

  it("finds the one that looks nearest, by lightness and hue alike", () => {
    expect(nearestColour(hexToOklch("#1f6feb"), [brick, sky, fern])?.id).toBe("sky");
    expect(nearestColour(hexToOklch("#c0392b"), [sky, fern, brick])?.id).toBe("brick");
    expect(nearestColour(hexToOklch("#2e8b57"), [sky, brick, fern])?.id).toBe("fern");
  });

  it("finds none among none, and the first of two alike", () => {
    expect(nearestColour(sky.color, [])).toBeUndefined();
    expect(
      nearestColour(sky.color, [
        { ...sky, id: "a" },
        { ...sky, id: "b" },
      ])?.id,
    ).toBe("a");
  });
});

describe("nearestReadable (#1219)", () => {
  const white = DEFAULT_THEME.colors["base-100"];
  const readsOnWhite = (shade: Oklch) => contrastRatio(shade, white) >= AA_TEXT;

  it("finds a one-off's nearest lightness that reads, in its own hue, and nothing if it reads", () => {
    const pale: Oklch = { l: 0.82, c: 0.1, h: 30 };
    const shade = nearestReadable(pale, readsOnWhite);
    if (shade === undefined) throw new Error("no shade");

    expect(readsOnWhite(shade)).toBe(true);
    expect(shade.l).toBeLessThan(pale.l);
    expect(Math.abs(shade.h - pale.h)).toBeLessThan(1);
    expect(nearestReadable(shade, readsOnWhite)).toBeUndefined();
  });

  it("finds nothing when no lightness reads", () => {
    expect(nearestReadable({ l: 0.5, c: 0, h: 0 }, () => false)).toBeUndefined();
  });
});

describe("readableShade (#1174)", () => {
  const withColor = (role: "primary" | "base-content", color: Oklch) =>
    themeTokensSchema.parse({
      ...withoutInverse,
      colors: { ...DEFAULT_THEME.colors, [role]: color },
    });
  const pageIssues = (theme: ThemeTokens, role: string) =>
    contrastIssues(theme).filter(
      (issue) =>
        issue.palette === "colors" && (issue.background === role || issue.foreground === role),
    );

  it("suggests nothing for a colour that reads already", () => {
    expect(readableShade(DEFAULT_THEME, "primary")).toBeUndefined();
  });

  it("finds the nearest lightness in the colour's own hue where every pair it is in reads", () => {
    const pale: Oklch = { l: 0.8, c: 0.12, h: 150 };
    const theme = withColor("primary", pale);
    expect(pageIssues(theme, "primary")).not.toEqual([]);

    const shade = readableShade(theme, "primary");
    if (shade === undefined) throw new Error("no shade");
    // As close as a hex code holds it.
    expect(Math.abs(shade.c - pale.c)).toBeLessThan(0.005);
    expect(Math.abs(shade.h - pale.h)).toBeLessThan(1);
    // Darker, as the page is light, and no darker than it needs to be.
    expect(shade.l).toBeLessThan(pale.l);
    expect(pageIssues(withColor("primary", shade), "primary")).toEqual([]);
    const lighter = { ...shade, l: shade.l + 0.01 };
    expect(pageIssues(withColor("primary", lighter), "primary")).not.toEqual([]);
  });

  it("suggests a colour a screen shows, checked as it is drawn", () => {
    // A pale vivid yellow: at the lightness that reads on white, sRGB can't show its chroma.
    const yellow: Oklch = { l: 0.92, c: 0.19, h: 100 };
    const shade = readableShade(withColor("primary", yellow), "primary");
    if (shade === undefined) throw new Error("no shade");
    const drawn = hexToOklch(hexOf(shade));
    expect(drawn.l).toBeCloseTo(shade.l, 4);
    expect(drawn.c).toBeCloseTo(shade.c, 4);
    expect(shade.c).toBeLessThan(yellow.c);
    expect(pageIssues(withColor("primary", shade), "primary")).toEqual([]);
  });

  it("finds one in reversed sections, from the colours the theme shows there (5.60)", () => {
    const reversedIssues = (theme: ThemeTokens) =>
      contrastIssues(theme).filter(
        ({ palette, background, foreground }) =>
          palette === "inverse" && [background, foreground].includes("base-content"),
      );
    // A theme with colours of its own there, and one whose reversed colours are the page's Neutral.
    const own = structuredClone(DEFAULT_THEME);
    if (own.inverse === undefined) throw new Error("no reversed colours");
    own.inverse["base-content"] = { ...own.inverse["base-100"] };
    const made = structuredClone(themeTokensSchema.parse(withoutInverse));
    made.colors["neutral-content"] = { ...made.colors.neutral };
    for (const theme of [own, made]) {
      expect(reversedIssues(theme)).not.toEqual([]);
      const shade = readableShade(theme, "base-content", "inverse");
      if (shade === undefined) throw new Error("no shade");
      const fixed = {
        ...theme,
        inverse: { ...inverseColors(theme), "base-content": shade },
      };
      expect(reversedIssues(fixed)).toEqual([]);
      // The page's own text reads, so it's given none.
      expect(readableShade(theme, "base-content")).toBeUndefined();
    }
  });

  it("finds one for text too, which reads on every surface", () => {
    const grey: Oklch = { l: 0.7, c: 0, h: 0 };
    const shade = readableShade(withColor("base-content", grey), "base-content");
    if (shade === undefined) throw new Error("no shade");
    expect(pageIssues(withColor("base-content", shade), "base-content")).toEqual([]);
  });

  it("suggests none when no lightness reads with both colours it is between", () => {
    // Brand under mid-grey text, on a white page: dark enough for the page, nothing is dark enough
    // under the text, and light enough for the text, nothing reads on the page.
    const grey: Oklch = { l: 0.53, c: 0, h: 0 };
    const theme = themeTokensSchema.parse({
      ...withoutInverse,
      colors: { ...DEFAULT_THEME.colors, "primary-content": grey },
    });
    expect(readableShade(theme, "primary")).toBeUndefined();
  });
});

describe("contrastIssues (2.1)", () => {
  it("reports exactly the pairs below AA, in both palettes", () => {
    fc.assert(
      fc.property(
        fc.record(Object.fromEntries(COLOR_ROLES.map((role) => [role, color]))),
        (colors) => {
          const theme = themeTokensSchema.parse({ ...DEFAULT_THEME, colors, inverse: colors });
          const issues = contrastIssues(theme);
          for (const issue of issues) {
            const ratio = contrastRatio(
              theme.colors[issue.foreground],
              theme.colors[issue.background],
            );
            expect(ratio).toBeLessThan(issue.required);
            expect(issue.ratio).toBeLessThanOrEqual(ratio);
          }
          // The inverse palette is the same colours here, so it fails the same pairs.
          const page = issues.filter((issue) => issue.palette === "colors");
          expect(issues.filter((issue) => issue.palette === "inverse")).toHaveLength(page.length);
        },
      ),
    );
  });

  it("reports nothing for a theme whose pairs all pass", () => {
    const colors = Object.fromEntries(
      COLOR_ROLES.map((role) => [role, role.endsWith("content") ? BLACK : WHITE]),
    );
    const theme = themeTokensSchema.parse({
      ...DEFAULT_THEME,
      // Brand colours on the page need contrast with it too.
      colors: {
        ...colors,
        primary: BLACK,
        secondary: BLACK,
        accent: BLACK,
        "primary-content": WHITE,
        "secondary-content": WHITE,
        "accent-content": WHITE,
      },
    });
    const passing = themeTokensSchema.parse({ ...theme, inverse: theme.colors });

    expect(contrastIssues(passing)).toEqual([]);
  });

  it("names a failing pair, its ratio rounded down, and what it needs", () => {
    const grey: Oklch = { l: 0.7, c: 0, h: 0 };
    const theme = themeTokensSchema.parse({
      ...withoutInverse,
      colors: { ...DEFAULT_THEME.colors, "base-content": grey },
    });

    const issues = contrastIssues(theme).filter(
      (issue) => issue.palette === "colors" && issue.foreground === "base-content",
    );
    expect(issues.map((issue) => [issue.background, issue.required])).toEqual([
      ["base-100", AA_TEXT],
      ["base-200", AA_TEXT],
      ["base-300", AA_TEXT],
    ]);
    expect(issues[0]?.ratio).toBe(Math.floor(contrastRatio(grey, WHITE) * 100) / 100);
  });

  it("checks links apart from the text by colour alone against it: 3:1 (WCAG 1.4.1)", () => {
    const theme = (underline: ThemeTokens["links"]["underline"]) =>
      themeTokensSchema.parse({ ...DEFAULT_THEME, links: { underline } });
    const linkIssues = (tokens: ThemeTokens) =>
      contrastIssues(tokens).filter((issue) => issue.background === "base-content");

    // The default theme's primary is close to its text: fine underlined, too close otherwise.
    expect(linkIssues(theme("always"))).toEqual([]);
    expect(
      linkIssues(theme("hover")).map((issue) => [issue.palette, issue.required]),
    ).toContainEqual(["colors", AA_LARGE]);
  });

  it("checks the main colour as text on every surface: an outline button's label (2.13a)", () => {
    const theme = themeTokensSchema.parse({
      ...DEFAULT_THEME,
      colors: { ...DEFAULT_THEME.colors, primary: { l: 0.95, c: 0.02, h: 90 } },
    });

    const brand = contrastIssues(theme).filter(
      (issue) => issue.palette === "colors" && issue.foreground === "primary",
    );
    expect(brand.map((issue) => [issue.background, issue.required])).toEqual([
      ["base-100", AA_TEXT],
      ["base-200", AA_TEXT],
      ["base-300", AA_TEXT],
    ]);
  });
});

describe("presets (2.1)", () => {
  it("are valid themes, the development ones first, light first as a new site's", () => {
    expect(THEME_PRESETS.map((preset) => preset.preset)).toEqual([
      "light",
      "dark",
      "high-contrast-rounded",
      ...CURATED_THEMES.map((theme) => theme.preset),
    ]);
    expect(new Set(THEME_PRESETS.map((preset) => preset.preset)).size).toBe(THEME_PRESETS.length);
    for (const preset of THEME_PRESETS) {
      expect(themeTokensSchema.parse(preset)).toEqual(preset);
    }
    expect(themePreset("light")).toBe(DEFAULT_THEME);
    expect(themePreset("cupcake")).toBeUndefined();
  });

  it("have no pair of colours that is hard to read, so no site starts with a warning (#2879)", () => {
    // The colours a person chooses are warned about and never blocked (#312): these are ours.
    for (const preset of THEME_PRESETS) expect(contrastIssues(preset), preset.preset).toEqual([]);
  });

  it("have text on Brand that also reads on a hovered button (#2879)", () => {
    // daisyUI mixes 7% black into a hovered button, in OKLab: that much less lightness and chroma.
    const hovered = ({ l, c, h }: Oklch): Oklch => ({ l: l * 0.93, c: c * 0.93, h });
    for (const preset of THEME_PRESETS) {
      for (const colors of [preset.colors, inverseColors(preset)]) {
        expect(
          contrastRatio(colors["primary-content"], hovered(colors.primary)),
          preset.preset,
        ).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  it("keep the dark colours' links apart from the text when underlined on hover only (#2879)", () => {
    // Light's reversed sections and Dark's page: the same colours, whose Brand has least room here.
    const failing = (name: string, palette: "colors" | "inverse") => {
      const preset = themePreset(name);
      if (preset === undefined) return ["missing"];
      const theme = { ...preset, links: { ...preset.links, underline: "hover" } } as const;
      return contrastIssues(theme, (pair) => pair.palette === palette);
    };
    expect(failing("light", "inverse")).toEqual([]);
    expect(failing("dark", "colors")).toEqual([]);
  });
});

describe("curated themes (2.13)", () => {
  it("use one of the tested font pairings, in weights the catalogue has", () => {
    for (const theme of CURATED_THEMES) {
      const { heading, body } = theme.fonts;
      const headingFont = FONT_CATALOGUE.find((font) => font.family === heading.family);
      const bodyFont = FONT_CATALOGUE.find((font) => font.family === body.family);
      expect(headingFont, `${theme.preset}: ${heading.family}`).toBeDefined();
      expect(bodyFont, `${theme.preset}: ${body.family}`).toBeDefined();
      expect(headingFont?.fallback).toBe(heading.fallback);
      expect(bodyFont?.fallback).toBe(body.fallback);
      expect(
        FONT_PAIRINGS.some(
          (pairing) => pairing.heading === headingFont?.id && pairing.body === bodyFont?.id,
        ),
        `${theme.preset}: ${heading.family} with ${body.family}`,
      ).toBe(true);
      for (const style of ["h1", "h2", "h3", "h4", "h5", "h6"] as const) {
        expect(headingFont?.weights, `${theme.preset} ${style}`).toContain(
          theme.typeScale[style].weight,
        );
      }
      expect(bodyFont?.weights).toContain(theme.typeScale.body.weight);
    }
  });

  it("set their own reversed sections, light under a dark page and dark under a light one", () => {
    for (const theme of CURATED_THEMES) {
      const inverse = theme.inverse;
      expect(inverse, theme.preset).toBeDefined();
      if (inverse === undefined) continue;
      const [page, reversed] =
        theme.scheme === "light" ? [theme.colors, inverse] : [inverse, theme.colors];
      expect(page["base-100"].l, theme.preset).toBeGreaterThan(0.85);
      expect(reversed["base-100"].l, theme.preset).toBeLessThan(0.4);
      expect(reversed["base-content"].l, theme.preset).toBeGreaterThan(0.85);
    }
  });

  // Themes differ in style, not layout (PH2-15, 2.13d): each batch's themes look unlike one another.

  /**
   * The kind of heading font each curated theme's heading family is. A theme with a family not
   * listed fails below: classify it, and keep each batch's themes to different kinds.
   */
  const HEADING_STYLES: Readonly<Record<string, string>> = {
    "Playfair Display": "high-contrast serif",
    Montserrat: "geometric sans",
    "Bebas Neue": "condensed display",
    Inter: "grotesque sans",
    Quicksand: "rounded",
    Fraunces: "soft serif",
    "Cormorant Garamond": "old-style serif",
    "Plus Jakarta Sans": "humanist sans",
    "Roboto Slab": "slab",
    Bitter: "slab",
    Lora: "transitional serif",
    "Space Grotesk": "technical sans",
    Caveat: "handwritten",
    "DM Serif Display": "display serif",
    Unbounded: "wide display",
    Outfit: "geometric sans",
  };

  /** The hue band of a colour, a twelfth of the wheel each; grey for a colour with little chroma. */
  const hueBand = ({ c, h }: Oklch) => (c < 0.03 ? "grey" : String(Math.round(h / 30) % 12));

  /** A theme's colour character: monochrome with one accent, vivid or muted, and dark where the page is. */
  const character = (theme: ThemeTokens) => {
    const { colors } = theme;
    const strength = colors.primary.c >= 0.17 ? "vivid" : "muted";
    if (theme.scheme === "dark") return `dark and ${strength}`;
    const grey = (role: keyof typeof colors) => colors[role].c < 0.01;
    if (grey("base-100") && grey("base-content") && grey("secondary") && grey("accent")) {
      return "monochrome";
    }
    return strength;
  };

  /** What tells two themes apart at a glance, by name. */
  const traits = (theme: ThemeTokens) => ({
    "heading font": theme.fonts.heading.family,
    "body font": theme.fonts.body.family,
    "scheme lightness": theme.scheme,
    "primary hue band": hueBand(theme.colors.primary),
    corners: theme.radius.box,
    "card style": theme.cards.style,
    "heading case": theme.headings.case,
    spacing: theme.spacing,
    "button style": `${theme.buttons.shape} ${theme.buttons.style}`,
  });

  /** The curated themes in their batches: 2.13a–c's, then the ones added since (#1556). */
  const batches = CURATED_BATCHES;

  it("differ in at least 4 of their fonts, colours, corners, cards, headings, spacing and buttons", () => {
    CURATED_THEMES.forEach((theme, index) => {
      for (const other of CURATED_THEMES.slice(index + 1)) {
        const [mine, theirs] = [traits(theme), traits(other)];
        const differing = Object.entries(mine).filter(
          ([trait, value]) => theirs[trait as keyof typeof theirs] !== value,
        );
        expect(differing.length, `${theme.preset} and ${other.preset}`).toBeGreaterThanOrEqual(4);
      }
    });
  });

  it("count a dark theme with a vivid main colour apart from a dark and muted one (#1556)", () => {
    // The product owner's, 27 Dec 2026, so one batch may have a theme of each.
    const characters = CURATED_THEMES.filter(({ scheme }) => scheme === "dark").map((theme) => [
      theme.preset,
      character(theme),
    ]);
    expect(Object.fromEntries(characters)).toEqual({
      atelier: "dark and muted",
      darkroom: "dark and muted",
      ember: "dark and muted",
      harbour: "dark and muted",
      neon: "dark and vivid",
    });
  });

  it("share no heading font style or colour character within a batch", () => {
    for (const theme of CURATED_THEMES) {
      expect(HEADING_STYLES[theme.fonts.heading.family], theme.preset).toBeDefined();
    }
    for (const batch of batches) {
      const names = batch.map((theme) => theme.preset).join(", ");
      const styles = batch.map((theme) => HEADING_STYLES[theme.fonts.heading.family]);
      expect(new Set(styles).size, names).toBe(batch.length);
      expect(new Set(batch.map(character)).size, names).toBe(batch.length);
    }
    // The first three batches have one of each colour character, the range the product owner
    // approved for themes 1–4 (2.13d) and asked of the rest (2.13c).
    for (const batch of [CURATED_THEMES_A, CURATED_THEMES_B, CURATED_THEMES_C]) {
      expect(
        batch.map(character).toSorted(),
        batch.map((theme) => theme.preset).join(", "),
      ).toEqual(["dark and muted", "monochrome", "muted", "vivid"]);
    }
  });
});

describe("themeCss (2.1)", () => {
  it("writes colours as daisyUI does", () => {
    expect(oklchCss({ l: 0.45, c: 0.24, h: 277.023 })).toBe("oklch(45% 0.24 277.023)");
    expect(oklchCss({ l: 0.97807, c: 0.029, h: 256.847 })).toBe("oklch(97.807% 0.029 256.847)");
  });

  it("writes every role for the page and for inverse sections, with or without its own", () => {
    for (const theme of [DEFAULT_THEME, withoutInverse]) {
      const css = themeCss(theme);
      for (const role of COLOR_ROLES) {
        // The page's, a Reversed section's, and the page's again for a card in one (#1592).
        expect(css.split(`--color-${role}:`)).toHaveLength(4);
      }
      expect(css).toContain(`name: "${INVERSE_THEME}";`);
    }
    // The light preset's inverse sections are dark.
    expect(themeCss(DEFAULT_THEME)).toMatch(
      /name: "wf_inverse";\n {2}default: false;\n {2}color-scheme: dark;/,
    );
  });

  it("writes the colour roles' shades, following the role", () => {
    const css = themeCss(DEFAULT_THEME);

    expect(css).toContain("--color-primary-300: var(--wf-color-primary-300);");
    // Each theme sets its own shades, as `resolveColorRef` shows them.
    const shadeIn = (selector: string, palette: "colors" | "inverse") => {
      const block = css.slice(css.indexOf(`${selector} {`));
      const shade = resolveColorRef(DEFAULT_THEME, "primary-300", "mark", palette);
      expect(shade).toBeDefined();
      expect(block.slice(0, block.indexOf("}"))).toContain(
        `--wf-color-primary-300: ${oklchCss(shade?.color ?? DEFAULT_THEME.colors.primary)};`,
      );
    };
    shadeIn(':root, [data-theme="light"]', "colors");
    shadeIn('[data-theme="wf_inverse"]', "inverse");
    expect(css).not.toContain("--color-base-100-300");
  });

  it("writes every choice of the tokens as CSS", () => {
    const css = (change: Partial<ThemeTokens>) => themeCss({ ...DEFAULT_THEME, ...change });

    expect(css({ links: { underline: "hover" } })).toContain("--wf-link-decoration: none;");
    // Underlined on hover and focus whatever the theme says, and in the main colour unless always
    // underlined: a link must show it's one (WCAG 1.4.1, 2.13a).
    expect(css({ links: { underline: "hover" } })).toContain(
      "--wf-link-hover-decoration: underline;",
    );
    expect(css({ links: { underline: "hover" } })).toContain(
      "--wf-link-color: var(--color-primary);",
    );
    expect(css({ links: { underline: "always" } })).toContain("--wf-link-color: currentColor;");
    // In Reversed sections too, so the colour there is the inverse palette's main one.
    expect(
      css({ links: { underline: "hover" } }).split(`[data-theme="${INVERSE_THEME}"] {`)[1],
    ).toContain("--wf-link-color: var(--color-primary);");
    // The Shadow hover effect keeps a shadow under a theme without shadows.
    expect(css({ shadow: "none" })).toContain(
      "--wf-hover-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);",
    );
    expect(css({ links: { underline: "hover" } })).toContain(
      "--wf-link-hover-decoration: underline;",
    );
    expect(css({ effects: { depth: false, noise: true } })).toMatch(/--depth: 0;\n {2}--noise: 1;/);
    expect(css({ border: "thick" })).toContain("--border: 2px;");
    expect(css({ spacing: "compact" })).toContain("--spacing: 0.225rem;");
    // The shadow scale (#423): none, Tailwind's own for soft, or darker.
    expect(css({ shadow: "none" })).toContain("--shadow-md: 0 0 #0000;");
    expect(css({ shadow: "soft" })).not.toContain("--shadow-md:");
    expect(css({ shadow: "strong" })).toContain(
      "--shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.2), 0 2px 4px -2px rgb(0 0 0 / 0.2);",
    );
    // The buttons (#423): their shape and size on every button, their style on the main ones.
    const square = css({ buttons: { shape: "square", size: "s", style: "outline" } });
    expect(square).toContain("--wf-button-radius: 0rem;\n  --wf-button-height: 2rem;");
    expect(square).toContain("--radius-field: var(--wf-button-radius);");
    expect(square).toContain("--size: var(--wf-button-height);");
    expect(square).toContain(
      // Never a Button set to Filled (PH2-14).
      ".btn-primary:not(.btn-outline, .btn-ghost, .btn-link, .wf-filled) {\n    @apply btn-outline;",
    );
    const ghost = css({ buttons: { shape: "pill", size: "m", style: "ghost" } });
    expect(ghost).toContain("@apply btn-ghost;");
    // On a dark band, an outline or ghost button takes the band's text colour (2.13a).
    for (const styled of [square, ghost]) {
      expect(styled).toContain(
        ".bg-neutral .btn-primary:not(.btn-outline, .btn-ghost, .btn-link, .wf-filled) {\n    --btn-color: var(--color-neutral-content);",
      );
    }
    // A Hero's second button, outlined, is a text link beside outlined main buttons (HH-5), and
    // stays outlined beside filled or ghost ones.
    expect(square).toContain("@utility wf-second-button {\n  @apply btn-link;\n}");
    expect(ghost).not.toContain("wf-second-button");
    const filled = css({ buttons: { shape: "pill", size: "m", style: "filled" } });
    expect(filled).not.toContain("@apply");
    expect(filled).not.toContain("wf-second-button");
    // Rounded buttons keep the theme's field corners, as they always had.
    const rounded = css({ buttons: { shape: "rounded", size: "m", style: "filled" } });
    expect(rounded).not.toContain("--radius-field: var(--wf-button-radius);");
    expect(css({ radius: { box: "none", field: "full", selector: "s" } })).toContain(
      "--radius-selector: 0.25rem;\n  --radius-field: 9999px;\n  --radius-box: 0rem;",
    );
  });

  it("writes the theme's style only when it isn't as sites always looked (2.13d)", () => {
    const css = (change: Partial<ThemeTokens>) => themeCss({ ...DEFAULT_THEME, ...change });
    const lines = (...each: string[]) => each.join("\n");
    // Titles, never a pull quote or a price in the heading font.
    const titles = ":is(h1, h2, h3, h4, h5, h6).font-heading";

    // As always: nothing written, so the default theme's stylesheet is as it was.
    expect(themeCss(DEFAULT_THEME)).not.toMatch(
      /\.font-heading|\.wf-card|img\.rounded-box|section:nth-child/,
    );
    // Headings: capitals or small capitals, with tracking of their own on top of the theme's.
    expect(css({ headings: { case: "uppercase", tracking: "normal" } })).toContain(
      lines(`${titles} {`, "    text-transform: uppercase;", "    letter-spacing: 0.06em;"),
    );
    expect(css({ headings: { case: "small-caps", tracking: "wide" } })).toContain(
      lines("    font-variant-caps: all-small-caps;", "    letter-spacing: 0.1em;"),
    );
    expect(css({ headings: { case: "normal", tracking: "tight" } })).toContain(
      lines(`${titles} {`, "    letter-spacing: -0.02em;", "  }"),
    );
    // Cards on the page's surface, outlined or raised; a raised card keeps a shadow under a
    // theme without shadows.
    expect(css({ cards: { style: "outlined" } })).toContain(
      lines(
        "section .wf-card {",
        "    background-color: var(--color-base-100);",
        "    border: var(--border) solid var(--color-base-300);",
      ),
    );
    expect(css({ cards: { style: "raised" }, shadow: "none" })).toContain(
      "    box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1);",
    );
    // Photos square or softer.
    expect(css({ images: { corners: "square" } })).toContain(
      lines("img.rounded-box {", "    border-radius: 0;"),
    );
    expect(css({ images: { corners: "soft" } })).toContain("border-radius: 1.5rem;");
    // Every second section on the second surface, under sections' own colours, with flat cards
    // on the page's surface there: the exported page's, and another place the caller names (the
    // canvas's, A19), which an export doesn't.
    const canvasSections = ".canvas > div > section";
    const alternating = themeCss(
      { ...DEFAULT_THEME, sections: { rhythm: "alternating" } },
      { evenSections: [canvasSections] },
    );
    const exported = `${PAGE_EVEN_SECTIONS}:not([data-theme])`;
    const canvas = `${canvasSections}:not([data-theme])`;
    expect(alternating).toContain(
      lines(
        "@layer components {",
        `  ${exported} {`,
        "    background-color: var(--color-base-200);",
      ),
    );
    expect(css({ sections: { rhythm: "alternating" } })).not.toContain(canvasSections);
    for (const selector of [exported, canvas]) {
      expect(alternating).toContain(`  ${selector} .wf-card {`);
      // Any section framed on the page's surface by its own class too.
      expect(alternating).toContain(
        lines(`  ${selector}.bg-base-100 {`, "    background-color: var(--color-base-200);"),
      );
    }
    expect(css({ sections: { rhythm: "alternating" }, cards: { style: "raised" } })).not.toContain(
      `${exported} .wf-card {`,
    );
    // A rule per selector, never a list: a browser without :has() (Firefox ESR 115) would drop a
    // list whole, the exported page's stripes with the canvas's.
    expect(
      alternating
        .split(lines("", ""))
        .filter((line) => line.includes("nth-child") && line.includes(", ")),
    ).toEqual([]);
    expect(alternating).toContain(`  ${canvas} {`);
  });

  it("gives each card taking a turn its row's colours, the canvas's cards only when asked (#1641)", () => {
    const canvasCard = `:has(> .${TURNED_CARD_CLASS})`;
    const lines = (...each: string[]) => each.join("\n");
    const turn = (card: string, n: number, role: string) =>
      lines(
        `  & > :nth-child(3n + ${n} of ${card}) {`,
        `    --wf-turn: var(--color-${role});`,
        `    --wf-turn-text: var(--color-${role}-content);`,
        "  }",
      );
    const site = themeCss(DEFAULT_THEME);
    const canvas = themeCss(DEFAULT_THEME, { canvasChild: (name) => `:has(> .${name})` });
    for (const [index, role] of CARD_TURN_COLORS.entries()) {
      expect(site).toContain(turn(`.${TURNED_CARD_CLASS}`, index + 1, role));
      // A rule of its own: a browser that can't read `:has()` keeps the site's.
      expect(canvas).toContain(turn(`.${TURNED_CARD_CLASS}`, index + 1, role));
      expect(canvas).toContain(turn(canvasCard, index + 1, role));
    }
    expect(site).not.toContain(canvasCard);
    // Its links are in its text's colour, so always underlined, on a theme that underlines on hover.
    const onHover = themeCss({ ...DEFAULT_THEME, links: { underline: "hover" } });
    expect(onHover).toContain("  --wf-link-decoration: none;");
    expect(onHover.split(`@utility ${TURNED_CARD_CLASS} {`)[1]?.split("}")[0]).toContain(
      "--wf-link-decoration: underline;",
    );
    // A plain card's colours where the row gave none; over a theme's own card style either way.
    expect(site).toContain(
      "background-color: var(--wf-turn, var(--color-base-200)) !important;\n  color: var(--wf-turn-text, var(--color-base-content));",
    );
  });

  it("puts every other row's picture on the right, the canvas's rows only when asked (#1635)", () => {
    const wrapper = (name: string) => `:has(> .${name})`;
    const right = (which: string, row: string) =>
      `  & > :nth-child(${which} of ${row}) {\n    --wf-picture-side: 1;\n  }`;
    const list = (css: string, name: string) => css.split(`@utility ${name} {`)[1]?.split("\n}")[0];
    const site = themeCss(DEFAULT_THEME);
    const canvas = themeCss(DEFAULT_THEME, { canvasChild: wrapper });
    for (const [name, which] of [
      [PICTURE_ROWS_CLASS, "even"],
      [PICTURE_ROWS_RIGHT_CLASS, "odd"],
    ] as const) {
      expect(list(site, name)).toBe(`\n${right(which, `.${PICTURE_ROW_CLASS}`)}`);
      // A rule of its own: a browser that can't read `:has()` keeps the site's.
      expect(list(canvas, name)).toBe(
        `\n${right(which, `.${PICTURE_ROW_CLASS}`)}\n${right(which, wrapper(PICTURE_ROW_CLASS))}\n${right(which, wrapper(PICTURE_PLACE_CLASS))}`,
      );
    }
  });

  it("draws a list's ticks in browsers that know only the prefixed mask too (#1589)", () => {
    const [, ticks = ""] = themeCss(DEFAULT_THEME).split("@utility wf-ticks {");
    // The prefixed one first: a browser that knows both reads the standard one.
    expect(ticks.split("\n}")[0]).toMatch(/ -webkit-mask: (url\(.*); *\n +mask: \1;/);
  });

  it("widens a single plan on the site, and Puck's wrapper of one only when asked (#1589)", () => {
    const wrapper = "[data-wrapper]";
    const site = themeCss(DEFAULT_THEME);
    const canvas = themeCss(DEFAULT_THEME, { shownCards: [wrapper] });
    const alone = `& > :nth-child(1 of ${wrapper}):nth-last-child(1 of ${wrapper})`;

    for (const css of [site, canvas]) {
      expect(css).toContain("    & > .site-pricing-plan:only-child {\n      width: 100%;");
    }
    expect(canvas).toContain(`    ${alone} {\n      width: 100%;`);
    expect(canvas).toContain(`    ${alone} > .site-pricing-plan {\n      display: grid;`);
    expect(site).not.toContain("nth-last-child(1 of");
    // One with nothing under What's included takes the whole width, an empty text on the canvas too.
    const emptied = themeCss(DEFAULT_THEME, { shownCards: [wrapper], emptyTexts: [".blank"] });
    expect(site).toContain("> .site-pricing-details > div:empty");
    expect(site).not.toContain(".blank");
    expect(emptied).toMatch(
      /nth-last-child[^\n]*:has\([^\n]*> \.site-pricing-details \.blank\):not\(:has\(> picture\)\) \{/,
    );
    // Its gaps follow the theme's Spacing, which a size in rem wouldn't.
    const [, rules = ""] = site.split("@utility wf-one-plan {");
    expect(rules.split("\n}")[0]).not.toMatch(/(?:gap|margin)[\w-]*:[^;]*rem/);
  });

  it("counts a wall's testimonials on the site, and Puck's wrappers only when asked (#1601)", () => {
    const wrapper = "[data-wrapper]";
    const wall = (css: string) => css.split("@utility wf-wall {")[1]?.split("\n}")[0] ?? "";
    const site = wall(themeCss(DEFAULT_THEME));
    const canvas = wall(themeCss(DEFAULT_THEME, { shownCards: [wrapper] }));

    expect(site).toContain("&:has(> :nth-child(5 of .site-testimonial)) { columns: 3; }");
    expect(canvas).toContain(site.trimEnd());
    expect(canvas).toContain(`&:has(> :nth-child(5 of ${wrapper})) { columns: 3; }`);
  });

  it("counts a row's pictures from three to seven, and only a visitor's on the canvas (#1667)", () => {
    const strip = (css: string) =>
      css.split("@utility wf-picture-strip {")[1]?.split("\n}")[0] ?? "";
    const site = strip(themeCss(DEFAULT_THEME));
    const canvas = strip(themeCss(DEFAULT_THEME, { shownCards: ["[data-shown]"] }));

    // Two to six go across, so three to seven are the first too many.
    expect([...site.matchAll(/--wf-count: (\d);/g)].map(([, count]) => count)).toEqual([
      "3",
      "4",
      "5",
      "6",
      "7",
    ]);
    // Firefox ESR 115 has no `:has()`: with it, a site there would show no part of the next one.
    expect(site).not.toContain(":has(");
    expect(canvas).toContain("&:has(> :nth-child(3 of [data-shown])) { --wf-count: 3; }");
    // In the theme's Spacing, which a size in rem wouldn't follow.
    expect(site).toContain("var(--spacing) * var(--wf-gap)");
  });

  it("draws a moving strip in one line where scripts run, but never on the canvas (#2093)", () => {
    const strip = (css: string) =>
      css.split("@utility wf-moving-strip {")[1]?.split("\n}")[0] ?? "";
    const site = strip(themeCss(DEFAULT_THEME));
    const canvas = strip(themeCss(DEFAULT_THEME, { noScripts: true }));
    const running = "@media screen and (prefers-reduced-motion: no-preference) {";

    expect(site).toContain(
      "@media screen and (scripting: enabled) and (prefers-reduced-motion: no-preference) {",
    );
    expect(canvas).not.toContain("scripting");
    // Once it runs it's the same in both, and never on paper or with less motion.
    expect(site.split(running)[1]).toBe(canvas.split(running)[1]);
    expect(site).toContain("transform: none !important;");
  });

  it("gives a card in a Reversed section the page's own palette, whole and alone (#1592)", () => {
    /** What the block opened by `opener` declares. */
    const block = (css: string, opener: string) => {
      const [, after = ""] = css.split(`${opener}\n`);
      const [inside = ""] = after.split("\n}");
      expect(inside, opener).not.toBe("");
      return [...inside.matchAll(/^ {2}([\w-]+): (.*);$/gm)].map(
        ([, name = "", value = ""]) => [name, value] as const,
      );
    };
    const sky = { id: "sky", name: "Sky", color: { l: 0.7, c: 0.12, h: 230 } };
    for (const preset of THEME_PRESETS) {
      for (const underline of ["always", "hover"] as const) {
        const theme: ThemeTokens = { ...preset, ownColors: [sky], links: { underline } };
        const page = `:root, [data-theme="${theme.preset}"] {`;
        const reversed = `[data-theme="${INVERSE_THEME}"] {`;
        const site = themeCss(theme);
        const daisy = (name: string) => `@plugin "daisyui/theme" {\n  name: "${name}";`;
        const values = themeValuesCss(theme, {});
        const sheets = [
          {
            page: [...block(site, daisy(theme.preset)), ...block(site, page)],
            reversed: [...block(site, daisy(INVERSE_THEME)), ...block(site, `\n${reversed}`)],
            card: block(site, `@utility ${PAGE_PALETTE_CLASS} {`),
          },
          {
            page: block(values, page),
            reversed: block(values, `\n${reversed}`),
            card: block(values, `.${PAGE_PALETTE_CLASS} {`),
          },
        ];
        for (const sheet of sheets) {
          const pages = new Map(sheet.page);
          const card = new Map(sheet.card);
          // Each is the page's own value, so none is left over from another theme or palette.
          for (const [name, value] of card) expect(pages.get(name), name).toBe(value);
          // Every colour the page has, and all a Reversed section changes: one added later too.
          const needed = [
            ...sheet.page.filter(([, value]) => value.includes("oklch(")),
            ...sheet.reversed.filter(([name, value]) => pages.get(name) !== value),
          ].map(([name]) => name);
          const missing = [...needed, "color-scheme", "--wf-link-color"].filter(
            (name) => name !== "default" && !card.has(name),
          );
          expect(missing, theme.preset).toEqual([]);
          expect(card.has("--wf-color-own-sky-300")).toBe(true);
          // Nothing but colours, what a Hard shadow is drawn in (#1570), and how much of one is in a field's edge: a hover set to Slow on the card would lose its speed (#1592).
          const others = [...card.keys()].filter(
            (name) =>
              !/colou?r|^--wf-ground-own-|^--wf-field-edge$/.test(name) &&
              !(theme.shadow === "hard" && name === "--wf-hover-shadow"),
          );
          expect(others).toEqual([]);
        }
      }
    }
  });

  it("stripes the sections a visitor sees on the exported page (2.13d)", () => {
    const happy = new Window();
    const { document } = happy;
    // No hidden sections there, and maybe something besides sections in `main`. The canvas's
    // are the engine's, tested against Puck's DOM (puck-dom.test.tsx, A19).
    document.body.innerHTML = [
      '<main id="main">',
      '<section id="a"></section><div></div><section id="c"></section>',
      '<section id="e"></section><section id="d" data-theme="wf_inverse"></section>',
      "</main>",
    ].join("");

    const striped = [...document.querySelectorAll(`${PAGE_EVEN_SECTIONS}:not([data-theme])`)].map(
      (section) => section.id,
    );
    void happy.happyDOM.close();

    // The second and fourth sections, c and d; d keeps its reversed colours.
    expect(striped).toEqual(["c"]);
  });

  it("sets the page title a size smaller on phones, never above 4xl (#419)", () => {
    const phone = (size: ThemeTokens["typeScale"]["h1"]["size"]) =>
      /@media \(width < 48rem\) \{\s*:root \{\s*--text-h1: ([^;]+);/.exec(
        themeCss({
          ...DEFAULT_THEME,
          typeScale: { ...DEFAULT_THEME.typeScale, h1: { ...DEFAULT_THEME.typeScale.h1, size } },
        }),
      )?.[1];
    // The default theme's 5xl is 4xl, as its titles always were on phones.
    expect(phone("5xl")).toBe("2.25rem");
    // A display size stops at 4xl, so it fits a 375 px screen.
    expect(phone("6xl")).toBe("2.25rem");
    expect(phone("3xl")).toBe("1.5rem");
    expect(phone("xs")).toBe("0.75rem");
  });

  it("quotes every font family the model allows, safely", () => {
    const css = (heading: string, body: string) =>
      themeCss({
        ...DEFAULT_THEME,
        fonts: {
          heading: { family: heading, fallback: "monospace" },
          body: { family: body, fallback: "serif" },
          accent: { family: heading, fallback: "monospace" },
        },
      });

    expect(css("Josefin Sans", "Mrs. Saint-Delafield")).toContain(
      '--font-sans: "Mrs. Saint-Delafield", ui-serif, Georgia, serif;\n  --font-heading: "Josefin Sans", ui-monospace, monospace;',
    );
    expect(css("Rock 'n' Roll One", "M PLUS 1p")).toContain(
      "--font-heading: \"Rock 'n' Roll One\", ui-monospace, monospace;",
    );
  });
});

describe("the Hard shadow (#1570)", () => {
  const TEXT = "var(--color-base-content)";
  const hard = (style: ThemeTokens["cards"]["style"]) =>
    themeCss({ ...DEFAULT_THEME, shadow: "hard", cards: { style } });

  it("is solid, in the text's colour, at every size", () => {
    const css = hard("flat");
    expect(css).toContain(`--shadow-sm: 2px 2px 0 ${TEXT};`);
    expect(css).toContain(`--shadow-md: 4px 4px 0 ${TEXT};`);
    expect(css).toContain(`--shadow-lg: 6px 6px 0 ${TEXT};`);
    // Nothing soft is left of Tailwind's own scale.
    for (const step of ["2xs", "xs", "xl", "2xl"]) {
      expect(css).toMatch(new RegExp(`--shadow-${step}: (\\d+)px \\1px 0 var\\(`));
    }
  });

  it("is the text's colour of the palette it's in when hovered", () => {
    // The page's, a Reversed section's and a page-coloured card's in one: a variable is worked out
    // where it's set, so one on the page alone would be black on a dark section.
    const line = `--wf-hover-shadow: 6px 6px 0 ${TEXT};`;
    const css = hard("flat");
    for (const start of [
      ':root, [data-theme="light"] {',
      `\n[data-theme="${INVERSE_THEME}"] {`,
      `@utility ${PAGE_PALETTE_CLASS} {`,
    ]) {
      const from = css.indexOf(start);
      expect(from, start).toBeGreaterThan(-1);
      expect(css.slice(from, css.indexOf("\n}", from)), start).toContain(line);
    }
    // The other shadows are black everywhere, so they're written once.
    for (const shadow of ["none", "soft", "strong"] as const) {
      expect(themeCss({ ...DEFAULT_THEME, shadow }).split("--wf-hover-shadow:")).toHaveLength(2);
    }
  });

  it("outlines raised and outlined cards in the text's colour, and leaves flat ones", () => {
    const card = (style: ThemeTokens["cards"]["style"]) => {
      const css = hard(style);
      const from = css.indexOf("  section .wf-card {");
      return from === -1 ? "" : css.slice(from, css.indexOf("}", from));
    };
    const outline = `border: var(--border) solid ${TEXT};`;
    expect(card("raised")).toContain(outline);
    expect(card("raised")).toContain(`box-shadow: 4px 4px 0 ${TEXT};`);
    expect(card("outlined")).toContain(outline);
    expect(card("outlined")).not.toContain("box-shadow");
    expect(card("flat")).toBe("");
  });

  it("falls straight down under the Header, which is as wide as the window", () => {
    expect(hard("flat")).toContain(
      `.site-header:is(.shadow-md, .data-scrolled\\:shadow-md[data-scrolled]):not([data-hidden]) {\n    --tw-shadow: 0 4px 0 ${TEXT};`,
    );
    expect(themeCss(DEFAULT_THEME)).not.toContain(".site-header:is(");
  });
});

describe("the scales' CSS for Theme Studio (2.3b)", () => {
  it("draws corners and shadows as the site's CSS does", () => {
    expect(radiusCss("none")).toBe("0rem");
    expect(radiusCss("full")).toBe("9999px");
    expect(shadowCss("none", "red")).toBe("none");
    expect(shadowCss("soft", "red")).toMatch(/rgb\(0 0 0 \/ 0\.1\)/);
    expect(shadowCss("strong", "red")).toMatch(/rgb\(0 0 0 \/ 0\.2\)/);
    // The editor's own text colour, as its window has none of the site's (#1570).
    expect(shadowCss("hard", "red")).toBe("4px 4px 0 red");
  });
});

describe("hexOf (#988)", () => {
  it("writes a colour as six lower-case hex digits, which read back as the same colour", () => {
    expect(hexOf(hexToOklch("#1f6feb"))).toBe("#1f6feb");
    expect(hexOf({ l: 0, c: 0, h: 0 })).toBe("#000000");
    expect(hexOf({ l: 1, c: 0, h: 0 })).toBe("#ffffff");
  });
});
