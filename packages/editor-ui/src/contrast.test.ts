import { describe, expect, it } from "vitest";
import { dialogStyles } from "./components/ui/dialog.js";
import { fieldControlClass } from "./components/ui/field-control.js";
import themeCss from "./theme.css?raw";

type Theme = "dark" | "light";

type Rgba = readonly [r: number, g: number, b: number, alpha: number];

/** The colour tokens (`#rrggbb` or `rgb(r g b / a)`) of one theme block of theme.css. */
function tokensOf(theme: Theme): ReadonlyMap<string, Rgba> {
  const selector = theme === "dark" ? ':root[data-theme="dark"] {' : ':root[data-theme="light"] {';
  const start = themeCss.indexOf(selector);
  const block = themeCss.slice(start, themeCss.indexOf("}", start));
  const tokens = new Map<string, Rgba>();
  for (const [, name = "", hex = ""] of block.matchAll(/--([\w-]+):\s*#([0-9a-f]{6});/gi)) {
    const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    tokens.set(name, [r, g, b, 1]);
  }
  const rgb = /--([\w-]+):\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\);/g;
  for (const [, name = "", r = "0", g = "0", b = "0", alpha = "1"] of block.matchAll(rgb)) {
    tokens.set(name, [Number(r), Number(g), Number(b), Number(alpha)]);
  }
  return tokens;
}

/** A translucent colour as it shows over an opaque one. */
function over(top: Rgba, base: Rgba): Rgba {
  const [r, g, b, a] = top;
  return [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a), 1];
}

/** WCAG 2.x relative luminance of an opaque colour. */
function luminance([r, g, b]: Rgba): number {
  const [lr = 0, lg = 0, lb = 0] = [r, g, b].map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

/** WCAG 2.x contrast ratio of two opaque colours, from 1 to 21. */
function contrast(a: Rgba, b: Rgba): number {
  const [light, dark] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

/** Every surface the editor shows text on. */
const SURFACES = [
  "background",
  "panel",
  "panel-group",
  "tabs",
  "titlebar",
  "toolbar",
  "card",
  "popover",
  "input",
  "muted",
  "secondary",
];

/** A code editor, and the line being written in it (#1223). */
const CODE = ["code", "code-line@code"];

/** Foreground → backgrounds it is used on as text: at least 4.5:1 (WCAG 1.4.3). */
const TEXT_PAIRS: Readonly<Record<string, readonly string[]>> = {
  foreground: [...SURFACES, "hover@panel", "hover@popover", "tab-active-top", ...CODE],
  // On `input` too as the placeholder in a field (theme.css's `::placeholder`, #1015).
  // A disabled item's reason in a menu, the command box and a tooltip, all on `popover` (UR-11).
  "muted-foreground": [
    "background",
    "panel",
    "panel-group",
    "tabs",
    "titlebar",
    "card",
    "input",
    "popover",
    ...CODE,
  ],
  "tab-inactive": ["tabs"],
  "card-foreground": ["card"],
  "popover-foreground": ["popover"],
  "secondary-foreground": ["secondary"],
  // A primary button, resting and under the pointer (#1015).
  "primary-foreground": ["primary", "primary-hover"],
  "destructive-foreground": ["destructive"],
  // Errors under fields and in dialogs, and messages that something failed.
  "destructive-text": ["background", "panel", "panel-group", "card", "popover", ...CODE],
  // Links in panels.
  info: ["panel", "card", ...CODE],
  // Strings in code.
  success: CODE,
  "save-status": ["titlebar"],
  // Translucent highlights, written `top@base`: selected rows, open menus, hovered rows.
  "accent-foreground": ["accent@panel", "accent@popover", "accent@input", "accent@toolbar"],
};

/** Controls, icons and outlines → what they sit on: at least 3:1 (WCAG 1.4.11). */
const UI_PAIRS: Readonly<Record<string, readonly string[]>> = {
  // On a chosen option's fill too, where the element toolbar draws it inside the button (#3025).
  ring: [
    "background",
    "panel",
    "panel-group",
    "tabs",
    "titlebar",
    "toolbar",
    "card",
    "input",
    "accent@input",
  ],
  // The active panel tab's edge, which tells it from the strip and from its lifted top (#524).
  "tab-active-edge": ["tabs", "tab-active-top", "panel"],
  // A control's edge, which tells it from what it sits on (#1453), and the brighter one the
  // toolbars, the title bar and a muted inset give the controls on them (#1683).
  "control-edge": ["popover", "panel", "background", "card"],
  "control-edge-raised": ["toolbar", "titlebar", "muted"],
  // What's chosen, its edge, and the scrollbars' thumbs, on what they sit on (#1683).
  "selected-edge": ["popover", "panel", "background", "card"],
  "scrollbar-thumb": ["popover", "panel", "background", "card"],
  // Colour-coded title-bar icons (UI1).
  success: ["titlebar"],
  // An AI app working without asking, and one connected, in the title bar's second row (#3025).
  warning: ["titlebar", "toolbar", "hover@toolbar"],
  info: ["titlebar", "toolbar", "hover@toolbar"],
  publish: ["titlebar"],
  "save-status": ["titlebar"],
  // A failed save's mark in the title bar's second row, at rest and under the pointer (#2447).
  "destructive-text-raised": ["toolbar", "hover@toolbar"],
  // The phone preview's dot, in its tag.
  "success-raised": ["accent@toolbar"],
  // The canvas's outlines sit on the user's page, white by default: hover and selection in the
  // accent, Show outlines and the columns' in the grid's magenta (LF-1).
  primary: ["page"],
  "grid-outline": ["page"],
};

/**
 * A disabled control's text and icons → what they sit on: 3:1 too (#1010), though WCAG exempts
 * them, so a disabled button reads as one. A filled button's fill is --muted while it's disabled.
 */
const DISABLED_PAIRS: Readonly<Record<string, readonly string[]>> = {
  disabled: ["background", "panel", "panel-group", "tabs", "titlebar", "card", "popover", "muted"],
  // On a toolbar, and a disabled field's or button's fill in one (#3025).
  "disabled-raised": ["toolbar", "muted"],
};

/**
 * A disabled field's edge → what the field sits on: under 3:1, so it never reads as a live
 * control's (#1744), which WCAG 1.4.11 allows an inactive one. Its text is `disabled` on `muted`,
 * above.
 */
const DISABLED_FIELD_EDGE_PAIRS: Readonly<Record<string, readonly string[]>> = {
  border: ["background", "panel", "panel-group", "card", "popover", "toolbar", "titlebar"],
};

/** The surfaces either side of a divider: between the panels, the canvas and the title bar. */
const BESIDE_DIVIDERS = [
  "background",
  "panel",
  "panel-group",
  "tabs",
  "titlebar",
  "toolbar",
  "canvas-backdrop",
];

/**
 * The dividers (`ResizableHandle`, the title bar's and the toolbars' lower edges) → the surfaces
 * either side of them: at least 1.5:1, so each panel reads as a panel (#1409).
 */
const DIVIDER_PAIRS: Readonly<Record<string, readonly string[]>> = {
  "border-strong": BESIDE_DIVIDERS,
};

/**
 * The edge of a dialog, Theme Studio and a popover → the editor around a dialog, dimmed by its
 * overlay (`scrim`): at least 3:1, so a dialog reads as one (#1409). Dark only: in light, the
 * white dialog itself stands out from the grey around it.
 */
const EDGE_PAIRS: Readonly<Record<string, readonly string[]>> = {
  "border-strong": BESIDE_DIVIDERS.map((surface) => `scrim@${surface}`),
};

/** A token's colour; `top@base` is a translucent token shown over an opaque one. */
function colour(tokens: ReadonlyMap<string, Rgba>, name: string): Rgba | undefined {
  const [topName = "", baseName] = name.split("@");
  const top = tokens.get(topName);
  if (baseName === undefined || top === undefined) {
    return top;
  }
  const base = tokens.get(baseName);
  return base === undefined ? undefined : over(top, base);
}

function failures(
  theme: Theme,
  pairs: Readonly<Record<string, readonly string[]>>,
  min: number,
  max = Number.POSITIVE_INFINITY,
) {
  const tokens = new Map([
    ...tokensOf(theme),
    ["page", [255, 255, 255, 1] as const],
    // A dialog's overlay (`bg-black/50`).
    ["scrim", [0, 0, 0, 0.5] as const],
  ]);
  return Object.entries(pairs).flatMap(([foreground, backgrounds]) =>
    backgrounds.flatMap((background) => {
      const fg = colour(tokens, foreground);
      const bg = colour(tokens, background);
      if (fg === undefined || bg === undefined || fg[3] !== 1 || bg[3] !== 1) {
        return [`${foreground} on ${background}: missing or translucent token`];
      }
      const ratio = contrast(fg, bg);
      return ratio >= min && ratio < max
        ? []
        : [`${foreground} on ${background}: ${ratio.toFixed(2)}:1`];
    }),
  );
}

describe("theme contrast (WCAG AA)", () => {
  it("computes ratios as WCAG does", () => {
    const white: Rgba = [255, 255, 255, 1];
    expect(contrast(white, [0, 0, 0, 1])).toBeCloseTo(21);
    expect(contrast([119, 119, 119, 1], white)).toBeCloseTo(4.48, 2);
    expect(over([0, 0, 0, 0.5], white)).toEqual([127.5, 127.5, 127.5, 1]);
  });

  it.each(["dark", "light"] as const)("defines the same tokens in the %s theme", (theme) => {
    expect([...tokensOf(theme).keys()].toSorted()).toEqual([...tokensOf("dark").keys()].toSorted());
  });

  it.each(["dark", "light"] as const)("has text at 4.5:1 or more in the %s theme", (theme) => {
    expect(failures(theme, TEXT_PAIRS, 4.5)).toEqual([]);
  });

  it.each(["dark", "light"] as const)(
    "has controls and icons at 3:1 or more in the %s theme",
    (theme) => {
      expect(failures(theme, UI_PAIRS, 3)).toEqual([]);
    },
  );

  it("gives the controls on the toolbars, the title bar and a muted inset their brighter edge", () => {
    // The surface redefines the edge, so a control's `border-control-edge` takes it (#1683).
    expect(themeCss.replaceAll(/\s+/g, " ")).toContain(
      ":is(.bg-toolbar, .bg-titlebar, .bg-muted) { --control-edge: var(--control-edge-raised); }",
    );
  });

  it("gives a toolbar's marks their brighter red and green, and its disabled controls their grey (#3025)", () => {
    expect(themeCss.replaceAll(/\s+/g, " ")).toContain(
      ".bg-toolbar { --destructive-text: var(--destructive-text-raised); --disabled: var(--disabled-raised); --success: var(--success-raised); }",
    );
  });

  it.each(["dark", "light"] as const)(
    "has disabled controls at 3:1 or more in the %s theme",
    (theme) => {
      expect(failures(theme, DISABLED_PAIRS, 3)).toEqual([]);
    },
  );

  it.each(["dark", "light"] as const)(
    "gives a disabled field a muted fill and an edge under 3:1 in the %s theme",
    (theme) => {
      for (const name of [
        "disabled:bg-muted",
        "disabled:border-border",
        "disabled:text-disabled",
      ]) {
        expect(fieldControlClass.split(" ")).toContain(name);
      }
      expect(failures(theme, DISABLED_FIELD_EDGE_PAIRS, 1, 3)).toEqual([]);
    },
  );

  it.each(["dark", "light"] as const)(
    "has dividers at 1.5:1 or more on either side in the %s theme",
    (theme) => {
      expect(failures(theme, DIVIDER_PAIRS, 1.5)).toEqual([]);
    },
  );

  it("has a dialog's edge at 3:1 or more on the dimmed editor in the dark theme", () => {
    // The scrim is the dialog's overlay.
    expect(dialogStyles.overlay).toContain("bg-black/50");
    expect(dialogStyles.content).toContain("border-border-strong");
    expect(failures("dark", EDGE_PAIRS, 3)).toEqual([]);
  });
});
