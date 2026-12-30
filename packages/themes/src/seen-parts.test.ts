import { SHADE_STEPS, SHADED_ROLES, type ThemeTokens } from "@webforge/model";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  AA_LARGE,
  AA_TEXT,
  contrastRatio,
  hexToOklch,
  resolveColorRef,
  SURFACES,
  shownColors,
} from "./colors.js";
import {
  FIELD_EDGE_SHARE,
  fieldEdge,
  fieldEdgeShare,
  fieldEdgeValue,
  RING_RULES,
} from "./control-rules.js";
import { THEME_PRESETS } from "./presets.js";

// That the parts of a control can be told from what's behind them (WCAG 1.4.11), as sums. What a
// browser draws is e2e/export/focus-ring.spec.ts's.

/** `CanvasText` and `Canvas` in Chromium, WebKit and Firefox, in a light palette and a dark one. */
const CANVAS: readonly (readonly [text: string, canvas: string])[] = [
  ["#000000", "#ffffff"],
  ["#ffffff", "#121212"],
  ["#ffffff", "#1e1e1e"],
  ["#fbfbfe", "#1c1b22"],
];

const PALETTES = ["colors", "inverse"] as const;
type Colors = ThemeTokens["colors"];

describe("the focus ring (#3087)", () => {
  it("has a line that's told from any colour there is, in every browser", () => {
    // A contrast goes by lightness alone, so the greys stand for every colour: a Background, a shade
    // of one, a see-through one, each point of a gradient and of a picture.
    for (const pair of CANVAS) {
      const lines = pair.map(hexToOklch);
      for (let grey = 0; grey <= 255; grey += 1) {
        const behind = hexToOklch(`#${grey.toString(16).padStart(2, "0").repeat(3)}`);
        const best = Math.max(...lines.map((line) => contrastRatio(line, behind)));
        expect(best, `${pair.join(" and ")} on grey ${grey}`).toBeGreaterThan(4);
      }
    }
  });

  it("isn't in the words' colour round a text being edited, nor in what the site's own code wrote", () => {
    expect(RING_RULES.filter((line) => line.startsWith("  :focus-visible"))).toEqual([
      "  :focus-visible:not([contenteditable], .wf-own *, .site-custom-code *) {",
    ]);
  });
});

describe("a form field's edge (#3093)", () => {
  /** The least contrast of the edge in `colors` on its field and each of the page's surfaces. */
  const least = (colors: Colors) => {
    const edge = fieldEdge(colors, fieldEdgeShare(colors));
    return Math.min(...SURFACES.map((surface) => contrastRatio(edge, colors[surface])));
  };

  it("is told from the field and every surface, in every theme, page and Reversed", () => {
    for (const theme of THEME_PRESETS) {
      for (const palette of PALETTES) {
        const colors = shownColors(theme, palette);
        const where = `${theme.preset} ${palette}`;
        expect(least(colors), where).toBeGreaterThanOrEqual(AA_LARGE);
        expect(fieldEdgeValue(colors), where).toBe(`  --wf-field-edge: ${FIELD_EDGE_SHARE}%;`);
      }
    }
  });

  it("takes more of the text's colour in a made theme that needs it, all of it at most", () => {
    const [preset] = THEME_PRESETS;
    if (preset === undefined) throw new Error("no themes");
    const part = (max: number) => fc.double({ min: 0, max, noNaN: true });
    const colour = fc.record({ l: part(1), c: part(0.12), h: part(360) });
    fc.assert(
      fc.property(colour, colour, part(0.08), (page, text, step) => {
        const darker = (by: number) => ({ ...page, l: Math.max(0, page.l - by) });
        const colors = {
          ...preset.colors,
          "base-100": page,
          "base-200": darker(step / 2),
          "base-300": darker(step),
          "base-content": text,
        };
        // A theme whose text can be read on its surfaces, as Theme Studio warns when it can't.
        fc.pre(SURFACES.every((surface) => contrastRatio(text, colors[surface]) >= AA_TEXT));
        expect(least(colors)).toBeGreaterThanOrEqual(AA_LARGE);
      }),
      { numRuns: 400 },
    );
    // Grey text that's only just read on a white page.
    const [white, grey] = [hexToOklch("#ffffff"), hexToOklch("#767676")];
    const pale = { "base-100": white, "base-200": white, "base-300": white, "base-content": grey };
    const faint = { ...preset.colors, ...pale };
    expect(fieldEdgeShare(faint)).toBeGreaterThan(FIELD_EDGE_SHARE);
    expect(fieldEdgeShare(faint)).toBeLessThan(100);
    expect(least(faint)).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it("or its fill is told from a coloured Background, on all but the mid-tones", () => {
    const roles = [...SHADED_ROLES, "neutral", "info", "success", "warning", "error"];
    const refs = [
      ...roles,
      ...SHADED_ROLES.flatMap((role) => SHADE_STEPS.map((s) => `${role}-${s}`)),
    ];
    let [neither, all] = [0, 0];
    for (const theme of THEME_PRESETS) {
      for (const palette of PALETTES) {
        const colors = shownColors(theme, palette);
        const parts = [colors["base-100"], fieldEdge(colors, fieldEdgeShare(colors))];
        for (const ref of refs) {
          const ground = resolveColorRef(theme, ref, "ground", palette)?.color;
          if (ground === undefined) throw new Error(`No colour is ${ref}`);
          all += 1;
          if (parts.every((each) => contrastRatio(each, ground) < AA_LARGE)) neither += 1;
        }
      }
    }
    // There the edge is still told from the fill. As a share, as a theme added has more of both: 452
    // of 3,434 when it was written.
    expect(all).toBeGreaterThan(3000);
    expect(neither / all).toBeLessThan(0.14);
  });
});
