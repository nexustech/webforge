import { DEFAULT_THEME, INVERSE_THEME, type ThemeTokens } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  darkGroundsOf,
  isDarkColour,
  STAGGERED,
  themeCss,
  themeShape,
  themeValuesCss,
  VALUE_TOKENS,
} from "./theme-css.js";

/** Themes that differ from the default in each value a shape leaves out, and in its own parts. */
const THEMES: readonly ThemeTokens[] = [
  DEFAULT_THEME,
  {
    ...DEFAULT_THEME,
    preset: "bistro",
    scheme: "dark",
    colors: {
      ...DEFAULT_THEME.colors,
      primary: { l: 0.62, c: 0.19, h: 30 },
      "base-100": { l: 0.18, c: 0.01, h: 260 },
    },
    inverse: undefined,
    radius: { box: "xl", field: "full", selector: "none" },
    border: "thick",
    effects: { depth: false, noise: true },
    spacing: "roomy",
    typeScale: {
      ...DEFAULT_THEME.typeScale,
      h1: { size: "6xl", weight: 800, leading: "tight" },
      body: { size: "lg", weight: 400, leading: "relaxed" },
    },
    links: { underline: "always" },
    buttons: { shape: "pill", size: "l", style: "outline" },
    shadow: "strong",
    headings: { case: "uppercase", tracking: "wide" },
    cards: { style: "raised" },
    images: { corners: "soft" },
    sections: { rhythm: "alternating" },
  },
  {
    ...DEFAULT_THEME,
    spacing: "compact",
    typeScale: { ...DEFAULT_THEME.typeScale, h1: { size: "xl", weight: 600, leading: "normal" } },
    buttons: { ...DEFAULT_THEME.buttons, size: "s", shape: "square" },
    shadow: "none",
  },
];

/** The rule each line of `themeCss` is in: the page's theme, the inverse one, or the phone's. */
function contextOf(lines: readonly string[], at: number, preset: string): string {
  for (let line = at; line >= 0; line--) {
    const text = lines[line] ?? "";
    if (text.startsWith("  name: ")) return text.includes(INVERSE_THEME) ? "inverse" : "page";
    if (text.startsWith(`[data-theme="${INVERSE_THEME}"]`)) return "inverse";
    if (text.startsWith("@media")) return "phone";
    if (text.startsWith("@theme {") || text.startsWith(`:root, [data-theme="${preset}"]`)) {
      return "page";
    }
  }
  return "none";
}

/** The declarations in each section of a values block, by its context. */
function sectionsOf(values: string, preset: string): Map<string, Set<string>> {
  const sections = new Map<string, Set<string>>();
  let context = "none";
  for (const line of values.split("\n")) {
    if (line.startsWith(`:root, [data-theme="${preset}"]`)) context = "page";
    else if (line.startsWith(`[data-theme="${INVERSE_THEME}"]`)) context = "inverse";
    else if (line.startsWith("@media")) context = "phone";
    const set = sections.get(context) ?? new Set<string>();
    set.add(line.trim());
    sections.set(context, set);
  }
  return sections;
}

describe("a theme's shape and values (3.2)", () => {
  it("differ from the theme's stylesheet source only in custom properties, each in the values", () => {
    for (const theme of THEMES) {
      const full = themeCss(theme).split("\n");
      const shaped = themeCss(themeShape(theme)).split("\n");
      const values = sectionsOf(themeValuesCss(theme, []), theme.preset);
      // The same rules, line for line: only values differ.
      expect(shaped.length, theme.preset).toBe(full.length);
      full.forEach((line, at) => {
        if (line === shaped[at]) return;
        expect(line, `${theme.preset}: ${line}`).toMatch(/^\s*(?:--[\w-]+|color-scheme): .+;$/);
        const context = contextOf(full, at, theme.preset);
        expect(values.get(context)?.has(line.trim()), `${theme.preset} ${context}: ${line}`).toBe(
          true,
        );
      });
    }
  });

  it("keeps what changes the rules or the fonts: the same shape for themes of the same parts", () => {
    const [first, second] = THEMES;
    if (first === undefined || second === undefined) throw new Error("no themes");
    const recoloured = { ...first, colors: second.colors, spacing: second.spacing };
    expect(themeShape(recoloured)).toEqual(themeShape(first));
    expect(themeShape(second)).not.toEqual(themeShape(first));
  });

  it("keeps the site's Animations: which the preview's stylesheet is compiled with from the shape (5.44)", () => {
    const moving = { ...DEFAULT_THEME, animations: "lively" as const };

    expect(themeShape(moving).animations).toBe("lively");
    expect(themeShape(moving)).not.toEqual(themeShape(DEFAULT_THEME));
  });

  it("declares the values as plain CSS, outside any layer, nothing for Tailwind to compile", () => {
    const values = themeValuesCss(THEMES[1] ?? DEFAULT_THEME, []);
    expect(values).not.toMatch(/@(?:theme|plugin|layer|apply)\b/);
    expect(values).toContain('[data-theme="bistro"] {');
    expect(values).toContain("--color-primary: oklch(62% 0.19 30);");
  });
});

describe("the line above a title (#1586)", () => {
  const cssWith = (headingCase: ThemeTokens["headings"]["case"]) =>
    themeCss({ ...DEFAULT_THEME, headings: { ...DEFAULT_THEME.headings, case: headingCase } });

  it("is in capitals only where the theme's headings are", () => {
    expect(cssWith("uppercase")).toMatch(/\.wf-eyebrow \{\s+text-transform: uppercase;/);
    expect(cssWith("normal")).not.toContain("wf-eyebrow");
    expect(cssWith("small-caps")).not.toContain("wf-eyebrow");
  });
});

describe("a Lively theme's cards (5.45, MO-1)", () => {
  const css = (animations?: ThemeTokens["animations"]) =>
    themeCss(animations === undefined ? DEFAULT_THEME : { ...DEFAULT_THEME, animations });

  it("brings each card in after the one before only on Lively, and never Subtle or Off", () => {
    for (const other of [undefined, "off", "subtle"] as const) {
      expect(css(other)).not.toContain("data-wf-entrance");
    }
    const lively = css("lively");
    // Every item that staggers, from the one list.
    for (const item of STAGGERED) expect(lively).toContain(item);
    // Hidden only on a page the script has marked, on screen, for visitors who welcome motion.
    expect(lively).toContain("@media screen and (prefers-reduced-motion: no-preference)");
    expect(lively).toMatch(
      /:root\[data-wf-animate\] \[data-wf-entrance\]:not\(\[data-wf-shown\]\) :is\([^)]*\):not\([^{]*\) \{\s*opacity: 0%;/,
    );
    // Not the cards of a section that stays still inside a moving Section (5.44).
    expect(lively).toContain(":not([data-wf-entrance] section:not([data-wf-entrance]) *)");
    // While its section moves in only: done, a card's hover keeps its own timing.
    expect(lively).toContain("[data-wf-shown]:not([data-wf-done])");
  });

  it("waits 100 ms more for each card, and 500 ms at most however many there are", () => {
    const delays = [
      ...css("lively").matchAll(
        /:nth-child\(([^)]+)\) \{\s*transition-delay: calc\(var\(--wf-entrance-delay\) \+ (\d+)ms\);/g,
      ),
    ].map(([, nth, ms]) => [nth, Number(ms)]);

    expect(delays).toEqual([
      ["2", 100],
      ["3", 200],
      ["4", 300],
      ["5", 400],
      ["n + 6", 500],
    ]);
    // The first with its section, and each after the section's own Delay (#2153), which a section
    // inside it doesn't take.
    expect(css("lively")).toContain("transition-delay: var(--wf-entrance-delay);");
    expect(css("lively")).toMatch(/\n {4}\[data-wf-entrance\] \{\s*--wf-entrance-delay: 0ms;/);
  });
});

describe("the theme's dark colours (HH-2)", () => {
  it("counts a colour as dark under half way in lightness, as a dark page's surface", () => {
    expect(isDarkColour({ l: 0.49, c: 0, h: 0 })).toBe(true);
    expect(isDarkColour({ l: 0.5, c: 0, h: 0 })).toBe(false);
  });

  it("lists the light theme's dark colours, and its reversed sections' surfaces as dark", () => {
    const grounds = darkGroundsOf(DEFAULT_THEME);

    expect(grounds.colors).toContain("neutral");
    expect(grounds.colors).not.toContain("base-100");
    // The shades keep their place in lightness whatever the colour: 700 and darker are dark.
    expect(grounds.colors).toContain("primary-700");
    expect(grounds.colors).not.toContain("primary-300");
    expect(grounds.inverse).toContain("base-100");
  });

  it("lists a dark theme's surface, and none of its reversed sections' light one", () => {
    const dark: ThemeTokens = {
      ...DEFAULT_THEME,
      colors: DEFAULT_THEME.inverse ?? DEFAULT_THEME.colors,
      inverse: DEFAULT_THEME.colors,
    };
    const grounds = darkGroundsOf(dark);

    expect(grounds.colors).toEqual(expect.arrayContaining(["base-100", "base-200", "base-300"]));
    expect(grounds.inverse).not.toContain("base-100");
  });

  it("lists the person's own colours that are dark, with their shades, by their refs", () => {
    const grounds = darkGroundsOf({
      ...DEFAULT_THEME,
      ownColors: [
        { id: "navy", name: "Navy", color: { l: 0.3, c: 0.1, h: 260 } },
        { id: "sky", name: "Sky", color: { l: 0.8, c: 0.1, h: 230 } },
      ],
    });

    expect(grounds.colors).toEqual(expect.arrayContaining(["own-navy", "own-sky-900"]));
    expect(grounds.colors).not.toContain("own-sky");
    // No opacity: a ref is looked up without its own.
    expect(grounds.colors.some((ref) => ref.includes("/"))).toBe(false);
  });
});

describe("VALUE_TOKENS (#1999)", () => {
  /** The default theme with each value token changed: every one has a change here, typed. */
  const CHANGED: Record<(typeof VALUE_TOKENS)[number], ThemeTokens> = {
    colors: {
      ...DEFAULT_THEME,
      colors: { ...DEFAULT_THEME.colors, primary: { l: 0.5, c: 0.2, h: 30 } },
    },
    scheme: { ...DEFAULT_THEME, scheme: "dark" },
    radius: { ...DEFAULT_THEME, radius: { ...DEFAULT_THEME.radius, box: "xl" } },
    border: { ...DEFAULT_THEME, border: "thick" },
    effects: { ...DEFAULT_THEME, effects: { depth: false, noise: true } },
    spacing: { ...DEFAULT_THEME, spacing: "roomy" },
    typeScale: {
      ...DEFAULT_THEME,
      typeScale: {
        ...DEFAULT_THEME.typeScale,
        body: { ...DEFAULT_THEME.typeScale.body, weight: 500 },
      },
    },
    links: { ...DEFAULT_THEME, links: { ...DEFAULT_THEME.links, underline: "hover" } },
  };

  it.each(VALUE_TOKENS)("%s is a value: it changes the values' CSS, not the shape's", (token) => {
    const changed = CHANGED[token];
    expect(themeValuesCss(changed, [])).not.toBe(themeValuesCss(DEFAULT_THEME, []));
    expect(themeCss(themeShape(changed))).toBe(themeCss(themeShape(DEFAULT_THEME)));
  });

  it("a token that isn't a value changes the shape", () => {
    const heading = {
      ...DEFAULT_THEME,
      fonts: { ...DEFAULT_THEME.fonts, heading: { family: "Lora", fallback: "serif" } },
    } satisfies ThemeTokens;
    expect(themeCss(themeShape(heading))).not.toBe(themeCss(themeShape(DEFAULT_THEME)));
  });
});
