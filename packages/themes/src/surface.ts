import {
  type ColorRole,
  type ElementPlace,
  eachNode,
  elementsAt,
  GRADIENT_END_DEFAULTS,
  type NodeDoc,
  type Oklch,
  type Responsive,
  resolveResponsive,
  SHADE_STEPS,
  type SiteDoc,
  type TextStyle,
  type ThemeTokens,
  valuesWithLook,
} from "@webforge/model";
import { AA_LARGE, AA_TEXT, contrastRatio, resolveColorRef, shownColors } from "./colors.js";

/** Tailwind's text sizes in CSS pixels, as the type scale names them. */
export const TEXT_PX: Readonly<Record<ThemeTokens["typeScale"][TextStyle]["size"], number>> = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  "2xl": 24,
  "3xl": 30,
  "4xl": 36,
  "5xl": 48,
  "6xl": 60,
};

/**
 * The least contrast WCAG AA asks of text in `styles` (F-DS-2): 3:1 for large text (at least 24 px,
 * or 18.66 px when bold), 4.5:1 for any other. Text set in several styles (a size per device)
 * needs what its smallest needs; text whose style isn't known, 4.5:1. The Edit panel's colour
 * field and Site Check ask the same (#670).
 */
export function contrastNeeded(theme: ThemeTokens, styles: readonly TextStyle[]): number {
  if (styles.length === 0) return AA_TEXT;
  return Math.max(
    ...styles.map((style) => {
      const { size, weight } = theme.typeScale[style];
      const px = TEXT_PX[size];
      return px >= 24 || (px >= 18.66 && weight >= 700) ? AA_LARGE : AA_TEXT;
    }),
  );
}

/**
 * What text is drawn on (#670): the palette its colours come from, the page's or a Reversed
 * section's (2.4), and the background colour behind it; or a picture behind it (a section's
 * background image, 2.26, or a Hero's in its background layout), `overPicture`, whose colours
 * can't be known, so no contrast is measured on it.
 */
export type Surface = {
  readonly palette: "colors" | "inverse";
  readonly background: Oklch;
  /**
   * A gradient behind it (CT-4), drawn over `background`: its two ends, the colours text on it is
   * measured on, each (CT-13).
   */
  readonly gradient?: readonly [Oklch, Oklch];
  /** A background picture is behind it, not `background`: its contrast can't be measured. */
  readonly overPicture?: true;
};

/** What an element draws itself on, as its component says: a theme colour, or the other palette. */
type OwnGround = { readonly ground: ColorRole } | "flipped";

/** `value`, set once or per device, as the desktop has it: the device most visitors' pages use. */
const onDesktop = (value: unknown) => resolveResponsive(value as Responsive<unknown>, "desktop");

/**
 * The two ends of the gradient `values` draw on the desktop, in `palette`, or none without a
 * direction: an end without a colour of its own draws with its default, Brand or Accent (CT-10).
 * An end's own opacity is left out, as a background's is.
 */
function gradientOf(
  theme: ThemeTokens,
  values: Readonly<Record<string, unknown>>,
  palette: Surface["palette"],
): readonly [Oklch, Oklch] | undefined {
  const direction = onDesktop(values.lookGradientDirection);
  if (typeof direction !== "string" || direction === "default") return undefined;
  const end = (name: keyof typeof GRADIENT_END_DEFAULTS) => {
    const own = onDesktop(values[name]);
    const resolved =
      typeof own === "string" ? resolveColorRef(theme, own, "ground", palette) : undefined;
    return (resolved ?? resolveColorRef(theme, GRADIENT_END_DEFAULTS[name], "ground", palette))
      ?.color;
  };
  const [from, to] = [end("lookGradientFrom"), end("lookGradientTo")];
  return from === undefined || to === undefined ? undefined : [from, to];
}

/**
 * The surface under an element whose `chain` of values runs from its section to itself, each with
 * its kind's look (#670): a Reversed section (`colors: "inverse"`) switches to the inverse palette,
 * and the nearest Appearance background (`lookBackground`) is what's behind, else the palette's
 * page colour; a gradient (CT-4) is drawn over its own element's background, so text on it is
 * measured on its two ends (CT-13). A background's own opacity is left out: it's taken as drawn in
 * full. A picture
 * one of them draws behind its content, as `pictureBehind` says by its place in the chain (the
 * component library knows which do), is drawn over its colours, so what's on it is `overPicture`,
 * unless an element nearer has a background of its own. `ownSurface` says, by its place too, what
 * one draws itself on before any of those (#1641, `ownSurfaceOf`): a colour of its palette, with
 * the text colour the theme pairs with it, or the page colour of the other palette (`flipped`): a
 * reversed card on the page, and one in the page's colours in a Reversed section.
 */
export function surfaceOf(
  theme: ThemeTokens,
  chain: readonly Readonly<Record<string, unknown>>[],
  pictureBehind: (at: number) => boolean = () => false,
  ownSurface: (at: number) => OwnGround | undefined = () => undefined,
): Surface {
  let palette: Surface["palette"] = "colors";
  let background: Oklch | undefined;
  let gradient: readonly [Oklch, Oklch] | undefined;
  let overPicture = false;
  for (const [at, values] of chain.entries()) {
    if (onDesktop(values.colors) === "inverse") {
      palette = "inverse";
      background = undefined;
      gradient = undefined;
      overPicture = false;
    }
    const own = ownSurface(at);
    if (own !== undefined) {
      if (own === "flipped") palette = palette === "inverse" ? "colors" : "inverse";
      background =
        own === "flipped"
          ? undefined
          : resolveColorRef(theme, own.ground, "ground", palette)?.color;
      gradient = undefined;
      overPicture = false;
    }
    const fill = onDesktop(values.lookBackground);
    if (typeof fill === "string") {
      const resolved = resolveColorRef(theme, fill, "ground", palette);
      if (resolved !== undefined) {
        background = resolved.color;
        gradient = undefined;
        overPicture = false;
      }
    }
    // Over its own background colour, a gradient is what's behind its content.
    const ends = gradientOf(theme, values, palette);
    if (ends !== undefined) {
      gradient = ends;
      overPicture = false;
    }
    // Drawn over its own colours: its picture is what's behind its content.
    if (pictureBehind(at)) overPicture = true;
  }
  const colors = shownColors(theme, palette);
  const surface: Surface = {
    palette,
    background: background ?? colors["base-100"],
    ...(gradient === undefined ? {} : { gradient }),
  };
  return overPicture ? { ...surface, overPicture: true } : surface;
}

/**
 * The contrast of `color` (at `opacity`) on `surface` (#670): on a gradient, the lower of its two
 * ends', where the text is hardest to read (CT-13); else on its background.
 */
export function contrastOn(surface: Surface, color: Oklch, opacity = 1): number {
  const behind = surface.gradient ?? [surface.background];
  return Math.min(...behind.map((each) => contrastRatio(color, each, opacity)));
}

/**
 * The theme's text colours, in the order {@link readableTextColour} prefers them: Text, then
 * Brand, Accent and Second accent, each plain and then by shade, as the colour field offers them.
 */
const TEXT_CANDIDATES: readonly string[] = [
  "base-content",
  ...(["primary", "secondary", "accent"] as const).flatMap((role) => [
    role,
    ...SHADE_STEPS.map((step) => `${role}-${step}`),
  ]),
];

/**
 * A theme text colour, as a colour ref, that reads on every colour of `surface` at `needed`
 * (ADR 0009, decision 4): Text if it does, else the one that reads best; none when none does.
 * What the warning and Site Check suggest for text on a gradient (CT-13).
 */
export function readableTextColour(
  theme: ThemeTokens,
  surface: Surface,
  needed: number,
): string | undefined {
  let best: { readonly ref: string; readonly ratio: number } | undefined;
  for (const ref of TEXT_CANDIDATES) {
    const shown = resolveColorRef(theme, ref, "mark", surface.palette);
    if (shown === undefined) continue;
    const ratio = contrastOn(surface, shown.color);
    if (ratio < needed) continue;
    if (ref === "base-content") return ref;
    if (best === undefined || ratio > best.ratio) best = { ref, ratio };
  }
  return best?.ref;
}

/** The elements from the top of `nodes` down to element `nodeId`, or none if it isn't there. */
function chainTo(nodes: readonly NodeDoc[], nodeId: string): readonly NodeDoc[] {
  for (const { node, ancestors } of eachNode(nodes)) {
    if (node.props.id === nodeId) return [...ancestors, node];
  }
  return [];
}

/** Element `nodeId` kept at `on`, after those that hold it, from the top; none if it isn't there. */
export const nodesDownTo = (site: SiteDoc, on: ElementPlace, nodeId: string): readonly NodeDoc[] =>
  chainTo(elementsAt(site, on), nodeId);

/** Whether an element, with its values, draws a picture behind its content, as its component does. */
type PictureBehindNode = (node: NodeDoc, values: Readonly<Record<string, unknown>>) => boolean;

/** What an element draws itself on in its parent, as its component says (#1641). */
type OwnSurfaceOfNode = (node: NodeDoc, parent: NodeDoc | undefined) => OwnGround | undefined;

/**
 * The surface under the last of `nodes`, which run from the top of a page to an element, each with
 * its kind's look (#670): {@link surfaceOf} with what `pictureBehind` and `ownSurface` say of each.
 */
export function surfaceUnder(
  theme: ThemeTokens,
  nodes: readonly NodeDoc[],
  pictureBehind: PictureBehindNode,
  ownSurface: OwnSurfaceOfNode = () => undefined,
): Surface {
  const chain = nodes.map((node) => valuesWithLook(node.props, theme.looks?.[node.type]));
  return surfaceOf(
    theme,
    chain,
    (at) => {
      const node = nodes[at];
      const values = chain[at];
      return node !== undefined && values !== undefined && pictureBehind(node, values);
    },
    (at) => {
      const node = nodes[at];
      return node === undefined ? undefined : ownSurface(node, nodes[at - 1]);
    },
  );
}

/**
 * The surface under element `nodeId` kept at `on` (#670), as {@link surfaceUnder} gives it: the
 * page's colours when it isn't found.
 */
export function surfaceAt(
  site: SiteDoc,
  on: ElementPlace,
  nodeId: string,
  pictureBehind: PictureBehindNode,
  ownSurface?: OwnSurfaceOfNode,
): Surface {
  return surfaceUnder(site.theme, nodesDownTo(site, on, nodeId), pictureBehind, ownSurface);
}
